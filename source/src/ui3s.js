/* FEM Sketch: ready-made plates, shells and solids, on a screen of their own beside the 2D sketch and the 3D floater.
   Needs FEMS (core3s.js) and FEMSX (models3s.js). Turn it, tap a named edge or face to hold it or load it, Solve, Modes. */
(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof FEMS === 'undefined' || typeof FEMSX === 'undefined') return;
  var PI = Math.PI, AX = ['X', 'Y', 'Z'];
  function $(id) { return document.getElementById(id); }
  function each(sel, fn) { Array.prototype.forEach.call(document.querySelectorAll(sel), fn); }
  function trim(v, d) { return (+v.toFixed(d)).toString(); }
  function fPk(v) { var a = Math.abs(v); if (!isFinite(v)) return '\u2013'; return a >= 1e-4 && a < 1e4 ? String(+v.toPrecision(3)) : v.toExponential(2); }   // three figures, as in the floater
  function f3(v) { var a = Math.abs(v); if (a < 1e-9) return '0'; if (a >= 1e4 && a < 1e15) return grp(v); return a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : a >= 1 ? v.toFixed(2) : a >= 0.01 ? v.toFixed(3) : v.toExponential(1); }
  function n3(v) { var a = Math.abs(v); return a >= 1000 ? String(Math.round(v)) : a < 1e-9 ? '0' : String(+v.toPrecision(3)); }   // a typed value, as short as it can be
  function grp(v) { return Math.round(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function clock() { return (window.performance && performance.now) ? performance.now() : Date.now(); }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  var KIND = { p: 'Pressure', f: 'Force', w: 'Dead load', h: 'Water', q: 'Torque' };
  var SEA = 1025 * 9.81, YIELD = 355e6, VMAX = 1e6, HMAX = 1e4;   // the largest value the load box takes, in its own unit; the highest water level in m
  var STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000];
  var AMPS = [0.25, 0.5, 1, 2, 4];
  var RAMP = [[44, 123, 182], [0, 166, 202], [72, 190, 120], [245, 200, 70], [215, 25, 28]], LUT = new Uint8Array(768);
  (function () {
    for (var i = 0; i < 256; i++) { var x = i / 255 * (RAMP.length - 1), k = Math.min(RAMP.length - 2, Math.floor(x)), f = x - k; for (var c = 0; c < 3; c++) LUT[3 * i + c] = Math.round(RAMP[k][c] + (RAMP[k + 1][c] - RAMP[k][c]) * f); }
  })();
  function rampCss(t) { var i = Math.round(clamp(t, 0, 1) * 255); return 'rgb(' + LUT[3 * i] + ',' + LUT[3 * i + 1] + ',' + LUT[3 * i + 2] + ')'; }

  var KEY = 'femmobile3s.v1', AZ0 = -0.62, EL0 = 0.44, MAXPIX = 760000;
  var VIEW = { panel: [-0.62, -0.42] };   // the stiffeners are under the plate, so that one starts seen from below
  function homeView() { var v = VIEW[S.id]; cam.az = v ? v[0] : AZ0; cam.el = v ? v[1] : EL0; }
  var S = { v: 1, id: 'plate', level: 1, mesh: true, field: 'vm', face: 1, unitU: 'mm', unitS: 'MPa', nm: FEMCount.START.s, open: false, az: AZ0, el: EL0, cfg: {}, opt: {}, ov: 3, clip: { on: false, axis: 1, f: 0.5, sgn: 1 } };
  var ui = { ranges: {}, cut: {}, pin: null, pinBox: null, look: null, sc: null, on: false, mode: 'view', sel: null, result: null, modes: null, modeIx: 0, amp: 1, scale: 1, anim: 1, maxShown: 0, probe: -1, play: true, pk: 'part', sf: 'f', sw: 'tap', sels: { n: [], e: [], f: [] }, box: null, dropped: 0, rm: { way: 'tap', what: 'both', items: null, src: '' } };
  var cam = { az: AZ0, el: EL0, s: 20, ox: 0, oy: 0, fitted: false, auto: true };
  var EX = null, CFG = null, SHELL = true, ND = 6, nn = 0, nF = 0, size = 1;
  /* the surface of the parts that are not elements (beams as tubes or boxes, links and springs as sticks, masses as blocks):
     its points at rest and moved, on the screen both ways, their colour values and movements, and which nodes carry a part */
  var SK = null, SW0, SW1, SX0, SY0, SZ0, SX1, SY1, SZ1, ST, SD, LN = null, BN = null, SKID = 30000;
  var W0, W1, X0, Y0, Z0, X1, Y1, Z1, XS, YS, ZS, D = null, FN, FV, FR, FID, FT, EL, LV = [], RF = [];
  var cv, ov, rctx, ctx, stage, img, zb, idb, cw = 0, ch = 0, bw = 0, bh = 0, rs = 1, rd = 1, os = 1, soft = false, zeps = 0, PIC = window.FEMDraw;   // PIC: the picture and its depth, drawn by draw3.js for both 3D screens
  var pal, raf = 0, paused = false, calm = false, animT0 = 0, saveTimer = 0, toastTimer = 0, brand0 = '', busy = false, busyKind = '', jobNo = 0, bgJob = null, workTick = 0, hits = [];
  var ghost = null, ghostKey = '', insL = 0, insR = 0;
  var C = null, SC = null, CL = false, BX = [[0, 1], [0, 1], [0, 1]], CAPS = [], NT = null, TM = 0, CEPS = 1e-6, CAPID = 250;   // the section plane: side of each node, the box, the cut faces of a solid
  var ptrs = {}, gest = null, placed = [], camSaved = false, undoCfg = null;

  /* ---------- saved state ---------- */
  function num(v, lo, hi, dflt) { v = +v; return isFinite(v) && v >= lo && v <= hi ? v : dflt; }
  /* what a result can be coloured by; the six components are in x y z, the principal stresses in the surface of a shell */
  var FS = [{ id: 'u', menu: 'Movement' }, { id: 'vm', menu: 'Stress: von Mises' },
    { id: 'xx', menu: 'σxx', name: 'σxx', signed: true }, { id: 'yy', menu: 'σyy', name: 'σyy', signed: true }, { id: 'zz', menu: 'σzz', name: 'σzz', signed: true },
    { id: 'xy', menu: 'τxy', name: 'τxy', signed: true }, { id: 'yz', menu: 'τyz', name: 'τyz', signed: true }, { id: 'zx', menu: 'τzx', name: 'τzx', signed: true },
    { id: 'p1', menu: 'Principal stress, largest σ1', name: 'σ1', signed: true }, { id: 'p3', menu: 'Principal stress, smallest σ3', name: 'σ3', signed: true }];
  var FACES = [[1, 'Top or outer'], [0, 'Middle'], [-1, 'Bottom or inner']];
  function fieldOf(id) { for (var i = 0; i < FS.length; i++) if (FS[i].id === id) return FS[i]; return FS[1]; }
  function faceName() { for (var i = 0; i < FACES.length; i++) if (FACES[i][0] === S.face) return FACES[i][1].toLowerCase() + ' face'; return ''; }
  function curField() { var f = fieldOf(S.field); return f.signed ? ui.result.field.get(f.id, S.face) : null; }
  function resUnit(kd) { return kd === 'u' ? S.unitU : S.unitS; }
  function fmtR(v, kd) { var u = resUnit(kd); return FEMRange.num(v * FEMRange.factor(kd, u)) + ' ' + u; }
  /* the lowest and highest of the result on show, in m or Pa */
  function dataOf(f, r) {
    var lo = Infinity, hi = -Infinity, i, v;
    if (f.id !== 'u') return hotOf(f, r).d;
    if (r.span) return r.span;   // a state from a run in time keeps the scale of the whole run
    for (i = 0; i < nn; i++) { v = Math.hypot(r.U[i * ND], r.U[i * ND + 1], r.U[i * ND + 2]); if (v < lo) lo = v; if (v > hi) hi = v; }
    return isFinite(lo) ? [lo, hi] : [0, 0];
  }
  /* ---------- where the stress is highest ----------
     For a stress, on the whole drawn surface: the meshed walls or the skin of the solids, and the beams and cells that take a colour with them. All of it counts, also what is
     turned away, hidden by another part or cut away by the section plane, so neither turning the model nor moving the plane changes the colours.
     { d: the lowest and highest value, q: the size that 99 % of that surface stays below, pin: the place of the largest size: k 'n' on the node i of the mesh or 's' on the
     point i of the drawn parts, v the value, h the size of what is drawn there, cut: whether the section plane cuts it, at: which corner of what is drawn; near: the corners
     within 2 % of the largest }. Worked out once for each result. */
  var HOT = new WeakMap(), HV = null;
  function quadArea(P, a, b, c, e) {
    var ux = P[3 * c] - P[3 * a], uy = P[3 * c + 1] - P[3 * a + 1], uz = P[3 * c + 2] - P[3 * a + 2], vx = P[3 * e] - P[3 * b], vy = P[3 * e + 1] - P[3 * b + 1], vz = P[3 * e + 2] - P[3 * b + 2];
    return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
  }
  function areas() {   // of each face, at each of its corners: first the mesh, then the parts
    if (EX.areas) return EX.areas;
    var nq = SK ? SK.ql.length : 0, W = new Float32Array(4 * (nF + nq)), i, k, a;
    for (i = 0; i < nF; i++) { a = quadArea(W0, FN[4 * i], FN[4 * i + 1], FN[4 * i + 2], FN[4 * i + 3]); for (k = 0; k < 4; k++) W[4 * i + k] = a; }
    for (i = 0; i < nq; i++) { a = quadArea(SW0, SK.quad[4 * i], SK.quad[4 * i + 1], SK.quad[4 * i + 2], SK.quad[4 * i + 3]); for (k = 0; k < 4; k++) W[4 * (nF + i) + k] = a; }
    return (EX.areas = W);
  }
  /* a stress at the points of the drawn parts, or null where they have none: a beam has its own stress along its wall, shown for von Mises; the components in the picture's axes belong to the meshed walls and the solid cells */
  function skinValues(f, r) { return !SK ? null : f.id === 'vm' ? skinVm(r).v : FEMS.nSolids(EX.model) ? skinSolid(r, f.id).v : null; }
  function cutPart(q) { return SK.kind[q] === 5 || (SK.ql[q] >= 0 && EX.model.lines[SK.ql[q]].cut === true); }
  function hotOf(f, r) {
    var key = f.id + (f.signed ? ':' + S.face : ''), all = HOT.get(r), c, fv, sv, W, n, i, j, k, v, top = -1, at = -1, lo = Infinity, hi = -Infinity, o;
    if (!all) HOT.set(r, all = {}); if (all[key]) return all[key];
    c = f.signed ? r.field.get(f.id, S.face) : null; fv = c ? c.v : r.vm; sv = skinValues(f, r); W = areas(); n = W.length;
    if (!HV || HV.length < n) HV = new Float32Array(n);
    function take(v, i) { var a = v < 0 ? -v : v; HV[i] = v; if (a > top) { top = a; at = i; } if (v < lo) lo = v; if (v > hi) hi = v; }
    for (i = 0; i < 4 * nF; i++) take(fv[FV[i]], i);
    for (i = 4 * nF; i < n; i += 4) {
      j = i - 4 * nF; k = sv ? sv[SK.quad[j]] + sv[SK.quad[j + 1]] + sv[SK.quad[j + 2]] + sv[SK.quad[j + 3]] : NaN;
      if (k === k) for (k = 0; k < 4; k++) take(sv[SK.quad[j + k]], i + k); else HV[i] = HV[i + 1] = HV[i + 2] = HV[i + 3] = NaN;   // no value there: it keeps its own colour
    }
    o = { q: FEMHot.below(HV, W, n), d: null, pin: null, near: [] };
    if (top > 1e-6 * r.maxVm) { o.pin = pinOn(at, HV[at]); for (i = 0; i < n; i++) if ((HV[i] < 0 ? -HV[i] : HV[i]) >= 0.98 * top) o.near.push(i, HV[i]); } else o.q = 0;   // smaller than that it is the rounding of a stress that is zero
    /* the largest may lie off the drawn points: inside a solid, or in a beam that is drawn as one of many bars */
    if (c) { if (c.lo < lo) lo = c.lo; if (c.hi > hi) hi = c.hi; k = -lo > hi; j = k ? c.loAt : c.hiAt; v = k ? c.lo : c.hi; } else { j = r.maxVmAt; v = r.maxVm; if (v > hi) hi = v; }
    if (o.pin && j >= 0 && Math.abs(v) > 1.001 * top) { o.pin.k = 'n'; o.pin.i = j; o.pin.v = v; o.pin.cut = true; o.near = []; top = Math.abs(v); }
    if (!c && SK && skinVm(r).top > hi) { hi = skinVm(r).top; if (hi > 1.001 * top) barPin(o, skinVm(r)); }
    if (!c && o.pin) o.pin.v = hi;
    o.d = isFinite(lo) ? [lo, hi] : [0, 0];
    return (all[key] = o);
  }
  /* the pin on the beam with the highest stress where bars are drawn in its place: on the most stressed point of a bar beside its more stressed end */
  function barPin(o, sv) {
    var l = EX.model.lines[sv.topAt], X = EX.model.X, best = -1, bd = Infinity, i, n, d; if (!l || !o.pin) return;
    n = sv.topEnd ? l.b : l.a;
    for (i = 0; i < SK.nv; i++) { if (!(sv.v[i] === sv.v[i])) continue; d = Math.hypot(SW0[3 * i] - X[3 * n], SW0[3 * i + 1] - X[3 * n + 1], SW0[3 * i + 2] - X[3 * n + 2]) - 0.01 * size * sv.v[i] / sv.top; if (d < bd) { bd = d; best = i; } }
    if (best >= 0) { o.pin.k = 's'; o.pin.i = best; o.pin.cut = false; o.near = []; }
  }
  function pinOn(at, v) { return { k: at < 4 * nF ? 'n' : 's', i: at < 4 * nF ? FN[at] : SK.quad[at - 4 * nF], v: v, h: Math.sqrt(areas()[at]), cut: at < 4 * nF || cutPart((at >> 2) - nF), at: at }; }
  /* Where the pin goes. In a structure with alike sides several places share the largest stress: it stays where it was while that place is within 2 % of the largest, so that it does not
     jump about between two answers or while a slider moves; else, of those within 0.2 %, it takes the one nearest the eye. */
  function choosePin(o) {
    var p = o.pin, L = o.near, was = ui.pinAt, d = basis().d, i, a, at = -1, best = -Infinity, z, P; if (!p) return (ui.pinAt = null);
    for (i = 0; i < L.length; i += 2) {
      a = L[i]; if (was === a) { at = a; break; } if (Math.abs(L[i + 1]) < 0.998 * Math.abs(p.v)) continue;
      P = a < 4 * nF ? W0 : SW0; z = 3 * (a < 4 * nF ? FN[a] : SK.quad[a - 4 * nF]); z = P[z] * d[0] + P[z + 1] * d[1] + P[z + 2] * d[2]; if (z > best + 1e-6 * size) { best = z; at = a; }
    }
    ui.pinAt = at < 0 ? null : at; return at < 0 ? p : pinOn(at, p.v);
  }
  /* von Mises stress in the walls of the beams and rods of this result, at the points of their surface (worked out once). What the parts carry is
     taken from the result, but not for a light state of a run in time, which holds the parts of the resting result beside its own U. */
  function skinVm(r) { return r.skinVm || (r.skinVm = FEMS.skinStress(EX.model, SK, r.U, 'vm', r.solid6, r.light || !r.parts ? null : r.parts.lines)); }
  /* a stress component or principal stress on the faces of the solid cells drawn with the parts (worked out once for each) */
  function skinSolid(r, id) { var c = r.skinS || (r.skinS = {}); return c[id] || (c[id] = FEMS.skinSolid(EX.model, SK, r.U, id, r.solid6)); }
  /* the colour scale: the Auto range, the full range or one set by hand for this result (see scale() in ui.js), and the unit.
     The trained model's answer and the solver's share one: that of the first of the two to be shown, and for a full range that of both. Their difference has its own. */
  function scaleOf(f) {
    var r = ui.result, kd = FEMRange.kindOf(f.id), d = dataOf(f, r), diff = r.kind === 'diff', fk = diff ? Object.assign({}, f, { key: f.id + ':diff' }) : f, want = ui.ranges[fk.key || f.id];
    var ck = f.id + ':' + S.face, two = window.FEMMLUI && !diff && !r.heat && !r.timeNote && !r.th ? window.FEMMLUI.pair() : null, sc = FEMRange.scale(fk, kd, resUnit(kd), d, want, f.id === 'u' ? null : hotOf(f, r).q, r.kind === 'ml' && ui.cut[ck]);
    if (!two || sc.own) return sc;
    if (sc.how === 'auto') { var was = two.auto[ck]; if (was === undefined) two.auto[ck] = sc.cut ? sc.R[1] : 0; else { sc.cut = was > 0; if (was) sc.R = [f.signed ? -was : 0, was]; } ui.cut[ck] = sc.cut; }
    if (!sc.cut) { var o = r === two.ml ? two.fe : two.ml, e = o ? dataOf(f, o) : d; sc.R = FEMRange.auto(!!f.signed, Math.min(d[0], e[0]), Math.max(d[1], e[1])); }
    return sc;
  }
  function save() { try { S.az = cam.az; S.el = cam.el; localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* storage may be off */ } }
  function saveSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(save, 400); }
  function load() {
    try {
      var d = JSON.parse(localStorage.getItem(KEY) || 'null'); if (!d || d.v !== 1) return;
      if (FEMSX.LIST.some(function (x) { return x.id === d.id; })) S.id = d.id;
      S.level = num(d.level, 0, 2, 1) | 0; S.mesh = d.mesh !== false; S.field = fieldOf(d.field === 's' ? 'vm' : d.field).id; S.face = d.face === -1 || d.face === 0 ? d.face : 1; S.open = !!d.open;
      S.unitU = FEMRange.unitOk('u', d.unitU); S.unitS = FEMRange.unitOk('s', d.unitS); S.nm = FEMCount.clean(d.nm, 's');
      S.az = num(d.az, -1e3, 1e3, AZ0); S.el = num(d.el, -1.5, 1.5, EL0); cam.az = S.az; cam.el = S.el; camSaved = true;
      if (d.cfg && typeof d.cfg === 'object' && !Array.isArray(d.cfg)) S.cfg = d.cfg;
      if (d.opt && typeof d.opt === 'object' && !Array.isArray(d.opt)) S.opt = d.opt;
      /* what was saved before the wind turbine stood on the floater w/ internal (no ov) keeps every choice but that floater, once */
      if (!(d.ov >= 2) && S.opt.turbine && typeof S.opt.turbine === 'object') delete S.opt.turbine.floater;
      /* and what was saved before its tower had an inside opens on that one, once */
      if (!(d.ov >= 3) && S.opt.turbine && typeof S.opt.turbine === 'object') delete S.opt.turbine.tower;
      var c = d.clip || {};
      S.clip = { on: c.on === true, axis: c.axis === 0 || c.axis === 2 ? c.axis : 1, f: num(c.f, 0, 1, 0.5), sgn: c.sgn === -1 ? -1 : 1 };
    } catch (e) { /* start fresh */ }
  }
  /* the heat side of the settings: what each named part does to the heat, and the heat values of the material */
  function cleanHeat(ex, q) {
    var d = FEMSX.heatDefaults(ex), h = { on: q.on ? 1 : 0, t0: num(q.t0, -273, 5000, d.t0), tref: num(q.tref, -273, 5000, d.tref), k: num(q.k, 1e-3, 1e4, d.k), c: num(q.c, 1, 1e5, d.c), al: num(q.al, 0, 1e-3, d.al), q: num(q.q, -1e12, 1e12, 0), bc: {} };
    if (q.bc && typeof q.bc === 'object') ex.regions.forEach(function (r) {
      var b = q.bc[r.name]; if (!b || !FEMSX.HEATK[b.k] || !isFinite(+b.v)) return;
      h.bc[r.name] = b.k === 'T' ? { k: 'T', v: num(b.v, -273, 5000, d.t0) } : b.k === 'q' ? { k: 'q', v: num(b.v, -1e12, 1e12, 0) } : { k: 'h', v: num(b.v, 0, 1e7, 0), ta: num(b.ta, -273, 5000, d.t0) };
    });
    return h;
  }
  /* The settings of an example, from what was saved: anything that does not fit the example is dropped. */
  function clean(ex, q) {
    var c = FEMSX.defaults(ex); if (!q || typeof q !== 'object') return c;
    try {
      if (q.sup && typeof q.sup === 'object') { c.sup = {}; ex.regions.forEach(function (r) { var k = q.sup[r.name]; if (typeof k === 'string' && FEMSX.supportOf(r, k)) c.sup[r.name] = k; }); }
      if (Array.isArray(q.loads)) {
        c.loads = []; var seen = {};
        q.loads.forEach(function (l) {
          var r = l && ex.byName[l.r]; if (!r || seen[l.r] || r.loads.indexOf(l.k) < 0 || !isFinite(+l.v) || Math.abs(+l.v) > VMAX * 1e6 || (+l.v < 0 && l.k !== 'q')) return;
          var o = { r: l.r, k: l.k, v: l.k === 'h' ? SEA : +l.v };
          if (l.k === 'f') { var d = Array.isArray(l.d) ? l.d.map(Number) : [0, 0, -1], dl = Math.hypot(d[0], d[1], d[2]); o.d = dl > 0 && isFinite(dl) ? [d[0] / dl, d[1] / dl, d[2] / dl] : [0, 0, -1]; if (vecOk(l.dv)) { o.dv = l.dv.map(Number); o.d = unitV(o.dv); } }
          if (l.k === 'h') o.top = num(l.top, -HMAX, HMAX, topOf(ex, r));
          seen[l.r] = 1; c.loads.push(o);
        });
      }
      c.g = q.g ? 1 : 0;
      if (ex.water) c.draft = num(q.draft, ex.water.range[0], ex.water.range[1], ex.water.draft0);
      if (q.heat && typeof q.heat === 'object' && !Array.isArray(q.heat)) c.heat = cleanHeat(ex, q.heat);
      c.pts = []; var keys = {};
      if (Array.isArray(q.pts)) q.pts.forEach(function (p) {
        var o = cleanPick(ex, p); if (!o) { if (p && (p.t === 'e' || p.t === 'f') && p.lv !== ex.level) ui.dropped++; return; }
        var e = FEMSX.pickEnt(ex, o); if (!e || keys[e.key]) return; keys[e.key] = 1; c.pts.push(o);
      });
      c.psup = []; var sk = {};
      if (Array.isArray(q.psup)) q.psup.forEach(function (s) {
        var o = cleanSup(ex, s); if (!o) { if (s && (s.t === 'e' || s.t === 'f') && SUPK[s.k] && s.lv !== ex.level) ui.dropped++; return; }
        var e = FEMSX.pickEnt(ex, o); if (!e || sk[e.key]) return; sk[e.key] = 1; c.psup.push(o);
      });
      if (Array.isArray(q.mats)) c.mats.forEach(function (m, i) {
        var s = q.mats[i] || {}; if (s.name !== undefined && s.name !== m.name) s = q.mats.filter(function (o) { return o && o.name === m.name; })[0] || {};   // another part's material sat here, since a part before it has been changed for another: its own is looked for by name
        m.E = num(s.E, 1e6, 1e13, m.E); m.nu = num(s.nu, 0, 0.49, m.nu); m.rho = num(s.rho, 1, 1e5, m.rho); if (m.rho0 !== undefined) m.rho0 = num(s.rho0, 1, 1e5, m.rho0); if (m.t !== undefined) m.t = num(s.t, 1e-4, tMax(ex), m.t);
      });
    } catch (e) { return FEMSX.defaults(ex); }
    return c;
  }
  /* A load placed on one node, element edge or element face, from what was saved. On another mesh a point force moves to the nearest node;
     a load on an element edge or face is dropped, since that edge or face is not there any more. */
  function placeAt(ex, p) {
    if (!p || typeof p !== 'object' || ['n', 'e', 'f'].indexOf(p.t) < 0 || !Array.isArray(p.at) || p.at.length !== 3) return null;
    var at = p.at.map(Number); if (!at.every(isFinite)) return null;
    if (p.lv !== ex.level) {
      if (p.t !== 'n') return null;
      var n = FEMSX.nearestNode(ex, at), X = ex.model.X; if (n < 0) return null;
      at = [X[3 * n], X[3 * n + 1], X[3 * n + 2]];
    }
    return FEMSX.pickEnt(ex, { t: p.t, at: at }) ? at : null;
  }
  function cleanPick(ex, p) {
    if (!p || typeof p !== 'object') return null;
    var v = +p.v;
    if (!isFinite(v) || !(v > 0) || v > VMAX * 1e6) return null;
    var o = { t: p.t, v: v, d: p.t === 'f' && p.d === 'n' ? 'n' : p.t === 'f' && p.d === 'w' && vecOk(p.wd) ? 'w' : vecOk(p.d) ? p.d.map(Number) : null, lv: ex.level };
    if (!o.d) return null;
    if (o.d === 'w') o.wd = p.wd.map(Number);
    if (o.d === 'n' && ex.kind === 'shell') o.s = p.s === -1 ? -1 : 1;
    var at = placeAt(ex, p); if (!at) return null;
    o.at = at; return o;
  }
  /* a support placed on a picked node, edge or face, from what was saved; the same rules as for a placed load */
  var SUPK = { fix: 'Fixed', pin: 'Pinned', x: 'Hold X', y: 'Hold Y', z: 'Hold Z' };
  function cleanSup(ex, s) {
    if (!s || typeof s !== 'object' || !SUPK[s.k] || (s.k === 'pin' && ex.kind !== 'shell')) return null;
    var at = placeAt(ex, s); return at ? { t: s.t, at: at, k: s.k, lv: ex.level } : null;
  }
  function vecOk(d) { return Array.isArray(d) && d.length === 3 && d.every(function (v) { return isFinite(+v) && Math.abs(+v) <= 1e6; }) && Math.hypot(+d[0], +d[1], +d[2]) > 1e-9; }
  function unitV(d) { var l = Math.hypot(d[0], d[1], d[2]); return [d[0] / l, d[1] / l, d[2] / l]; }
  function vtxt(d) { return '(' + d.map(function (v) { return trim(+v, 3); }).join(', ') + ')'; }
  function compText(d, v, unit) { var e = unitV(d); return AX.map(function (a, i) { return a + ' ' + f3(v * e[i]); }).join(', ') + ' ' + unit; }
  function pts() { return CFG.pts || (CFG.pts = []); }
  function psups() { return CFG.psup || (CFG.psup = []); }
  /* the thickest a shell may be made here: beyond about a fifth of the span it is a solid, not a shell */
  function tMax(ex) {
    if (!ex.tMax) { var X = ex.model.X, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (var i = 0; i < X.length; i++) { var k = i % 3; if (X[i] < lo[k]) lo[k] = X[i]; if (X[i] > hi[k]) hi[k] = X[i]; } ex.tMax = Math.min(5, +(Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 8).toPrecision(2)); }
    return ex.tMax;
  }
  /* the water level a surface starts with: the example's own, or else the top of the surface */
  function topOf(ex, r) {
    var t; ex.def.loads.forEach(function (l) { if (l.r === r.name && l.k === 'h' && l.top !== undefined) t = l.top; });
    if (t === undefined) { t = -Infinity; r.nodes.forEach(function (p) { t = Math.max(t, ex.model.X[3 * p + 2]); }); t = +t.toFixed(3); }
    return t;
  }
  /* is anything of the heat side in use: a part heated or cooled, heat made inside, or the temperatures as a load */
  function heatSet(c) { var h = c.heat; return !!h && (!!h.on || !!h.q || Object.keys(h.bc).length > 0); }
  function heatOn(name) { return CFG.heat ? CFG.heat.bc[name] || null : null; }
  function heatText(name) { var b = heatOn(name); return !b ? '' : b.k === 'T' ? 'held at ' + trim(b.v, 2) + ' \u00b0C' : b.k === 'q' ? (b.v < 0 ? 'heat out ' : 'heat in ') + FEMRange.num(Math.abs(b.v)) + ' W' : 'fluid at ' + trim(b.ta, 2) + ' \u00b0C'; }
  function sameAsStart() {
    var d = FEMSX.defaults(EX);
    function key(c) { return JSON.stringify([Object.keys(c.sup).sort().map(function (k) { return k + ':' + c.sup[k]; }), c.loads.filter(function (l) { return l.v; }).map(function (l) { return [l.r, l.k, l.v, l.d, l.top]; }).sort(), !!c.g, c.mats.map(function (m) { return [m.E, m.nu, m.rho0 !== undefined ? m.rho0 : m.rho, m.t]; }), (c.pts || []).map(function (p) { return [p.t, p.at, p.v, p.d, p.s, p.wd]; }), (c.psup || []).map(function (p) { return [p.t, p.at, p.k]; }), heatSet(c) ? c.heat : 0, c.draft]); }
    return key(d) === key(CFG) && (!(EX.patch || EX.own) || JSON.stringify(EX.opt) === JSON.stringify(FEMSX.build(S.id, 0).opt)) && !(itemNow().mesh || []).some(function (q) { return EX.opt[q.key] !== q.v; }) && !(EX.opt.finer && EX.opt.finer.near);
  }

  /* ---------- the example and what is drawn of it ---------- */
  function region(name) { return name && EX ? EX.byName[name] || null : null; }
  function loadOn(name) { for (var i = 0; i < CFG.loads.length; i++) if (CFG.loads[i].r === name) return CFG.loads[i]; return null; }
  /* what the Erase tool can take away: a support, or a load with a value */
  function loaded(r) { var l = loadOn(r.name); return !!(l && l.v); }
  function carries(r) { return !!CFG.sup[r.name] || loaded(r); }
  function nCarried() { return Object.keys(CFG.sup).length + CFG.loads.filter(function (l) { return !!l.v; }).length + pts().length + psups().length + (CFG.g ? 1 : 0); }
  /* the named edges and faces that the tool in hand lets you tap */
  function offer(r) { return ui.mode === 'heat' ? true : ui.mode === 'support' ? ui.pk === 'part' && r.sup.length > 0 : ui.mode === 'load' ? ui.pk === 'part' && r.loads.length > 0 : ui.mode === 'erase' ? carries(r) : false; }
  function lower(s) { return s.charAt(0).toLowerCase() + s.slice(1); }
  /* the sides of all the faces, each once: a side is kept in the list of the lower of its two nodes */
  function edgesOf(F, n, count) {
    var first = new Int32Array(count).fill(-1), next = new Int32Array(4 * n), out = new Int32Array(8 * n), m = 0;
    for (var i = 0; i < n; i++) for (var k = 0; k < 4; k++) {
      var a = F[4 * i + k], b = F[4 * i + (k + 1) % 4], lo = a < b ? a : b, hi = a < b ? b : a, q = first[lo]; if (a === b) continue;
      while (q >= 0 && out[2 * q] !== hi && out[2 * q + 1] !== hi) q = next[q];
      if (q >= 0) continue;
      out[2 * m] = a; out[2 * m + 1] = b; next[m] = first[lo]; first[lo] = m; m++;
    }
    return out.slice(0, 2 * m);
  }
  /* the name what is set on this example is kept under: an example that comes in two sizes keeps two */
  function store() { return EX.store || S.id; }
  function itemNow() { return FEMSX.LIST.filter(function (x) { return x.id === S.id; })[0]; }
  /* The cells of a meshed shape that are shaped worse than its limit: which, and how many. Those with no face on the skin are ringed in the picture, at their middles. */
  var MARK = null;
  function markLow() {
    MARK = null; if (!EX.good || !EX.opt || !(EX.opt.low > 0)) return; var on = new Uint8Array(EX.good.length), n = 0, worst = 1, i, seen, in_ = [];
    for (i = 0; i < on.length; i++) { if (EX.good[i] < worst) worst = EX.good[i]; if (EX.good[i] < EX.opt.low) { on[i] = 1; n++; } }
    if (n) { seen = new Uint8Array(on.length); for (i = 0; i < nF; i++) seen[FV[4 * i] >> 3] = 1; for (i = 0; i < on.length && in_.length < 400; i++) if (on[i] && !seen[i]) { var p = [0, 0, 0]; for (var k = 0; k < 8; k++) for (var d = 0; d < 3; d++) p[d] += W0[3 * EX.model.conn[8 * i + k] + d] / 8; in_.push(p); } }
    MARK = { on: on, n: n, worst: worst, hidden: in_ };
  }
  function remodel() {
    EX = FEMSX.build(S.id, S.level, S.opt[S.id]) || FEMSX.build((S.id = 'plate'), S.level);
    S.level = EX.level;   // what is asked for can need one size of the mesh
    CFG = S.cfg[store()] = clean(EX, S.cfg[store()]);
    var m = EX.model, X = m.X, c = m.conn, i, k, e, f;
    SHELL = EX.kind === 'shell'; ND = SHELL ? 6 : 3; nn = X.length / 3;
    W0 = new Float32Array(X); W1 = new Float32Array(3 * nn);
    X0 = new Float32Array(nn); Y0 = new Float32Array(nn); Z0 = new Float32Array(nn); X1 = new Float32Array(nn); Y1 = new Float32Array(nn); Z1 = new Float32Array(nn);
    XS = X0; YS = Y0; ZS = Z0;
    var lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (i = 0; i < nn; i++) for (k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], X[3 * i + k]); hi[k] = Math.max(hi[k], X[3 * i + k]); }
    size = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) || 1;
    BX = [[lo[0], hi[0]], [lo[1], hi[1]], [lo[2], hi[2]]]; C = new Float32Array(nn); NT = new Float32Array(nn); TM = 0; CEPS = 1e-6 * size;
    SK = FEMS.hasParts(m) ? FEMS.partSkin(m, 0.004 * size) : null; LN = null; BN = null;
    if (SK) {
      var nv = SK.nv; LN = new Uint8Array(nn);
      SW0 = SK.V; SW1 = new Float32Array(3 * nv); SX0 = new Float32Array(nv); SY0 = new Float32Array(nv); SZ0 = new Float32Array(nv); SX1 = new Float32Array(nv); SY1 = new Float32Array(nv); SZ1 = new Float32Array(nv);
      ST = new Float32Array(nv).fill(NaN); SD = new Float32Array(3 * nv);
      for (i = 0; i < nv; i++) { LN[SK.node[i]] = 2; for (k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], SW0[3 * i + k]); hi[k] = Math.max(hi[k], SW0[3 * i + k]); } }
      for (i = 0; i < m.conn.length; i++) if (LN[m.conn[i]]) LN[m.conn[i]] = 1;   // 1: a node of the mesh that also carries a part, 2: a node of parts alone
      BN = null; if (FEMS.nSolids(m)) { BN = new Uint8Array(nn); for (i = 0; i < m.solids.conn.length; i++) BN[m.solids.conn[i]] = 1; }   // nodes of solid cells lie on the faces drawn for them
      size = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) || 1; BX = [[lo[0], hi[0]], [lo[1], hi[1]], [lo[2], hi[2]]]; CEPS = 1e-6 * size;
    }
    if (SHELL) {
      nF = c.length / 4; FN = new Int32Array(c); FV = new Int32Array(4 * nF); FR = new Int16Array(nF).fill(-1); FID = new Int16Array(nF);
      for (i = 0; i < 4 * nF; i++) FV[i] = i;
      EX.blocks.forEach(function (b, bi) { for (var q = 0; q < b.ne; q++) FID[b.e0 + q] = (b.as === undefined ? bi : b.as) + 1; });   // as: the block a plate goes on from in another thickness, with no line between them
      EX.regions.forEach(function (r, ri) { if (r.elems) r.elems.forEach(function (el) { FR[el] = ri; }); });
    } else {
      var skin = EX.skin || FEMSX.outside(m), of = {};
      EX.regions.forEach(function (r, ri) { if (r.faces) r.faces.forEach(function (q) { of[q[0] * 6 + q[1]] = ri; }); });
      var BK = null; if (EX.blocks.some(function (b) { return b.free; })) { BK = new Uint8Array(c.length / 8); EX.blocks.forEach(function (b, bi) { BK.fill(bi, b.e0, b.e0 + b.ne); }); }   // cells of thin walls: an outline runs where one part, or one face of it, ends
      nF = skin.length; FN = new Int32Array(4 * nF); FV = new Int32Array(4 * nF); FR = new Int16Array(nF); FID = new Int16Array(nF);
      for (i = 0; i < nF; i++) {
        e = skin[i][0]; f = skin[i][1]; var fc = FEMS.FACE[f], n = [0, 0, 0, 0], cx = [0, 0, 0], fx = [0, 0, 0];
        for (k = 0; k < 4; k++) n[k] = c[8 * e + fc[k]];
        for (k = 0; k < 8; k++) { var p = c[8 * e + k]; cx[0] += X[3 * p] / 8; cx[1] += X[3 * p + 1] / 8; cx[2] += X[3 * p + 2] / 8; }
        for (k = 0; k < 4; k++) { fx[0] += X[3 * n[k]] / 4; fx[1] += X[3 * n[k] + 1] / 4; fx[2] += X[3 * n[k] + 2] / 4; }
        var ux = X[3 * n[2]] - X[3 * n[0]], uy = X[3 * n[2] + 1] - X[3 * n[0] + 1], uz = X[3 * n[2] + 2] - X[3 * n[0] + 2], vx = X[3 * n[3]] - X[3 * n[1]], vy = X[3 * n[3] + 1] - X[3 * n[1] + 1], vz = X[3 * n[3] + 2] - X[3 * n[1] + 2];
        var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, out = nx * (fx[0] - cx[0]) + ny * (fx[1] - cx[1]) + nz * (fx[2] - cx[2]) >= 0;
        for (k = 0; k < 4; k++) { var s = out ? k : 3 - k; FN[4 * i + k] = n[s]; FV[4 * i + k] = 8 * e + fc[s]; }
        if (!out) { nx = -nx; ny = -ny; nz = -nz; }
        FR[i] = of[e * 6 + f] === undefined ? -1 : of[e * 6 + f];
        /* an outline is drawn where this number changes: a named face, or else the side of the body the face looks to */
        var ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
        FID[i] = FR[i] >= 0 ? FR[i] + 1 : BK ? 100 + 3 * BK[e] + Math.min(f, 2) : 100 + (ax >= ay && ax >= az ? (nx > 0 ? 0 : 1) : ay >= az ? (ny > 0 ? 2 : 3) : (nz > 0 ? 4 : 5));
      }
    }
    FT = new Float32Array(4 * nF);
    RF = EX.regions.map(function () { return []; });
    for (i = 0; i < nF; i++) if (FR[i] >= 0) RF[FR[i]].push(i);
    EL = edgesOf(FN, nF, nn);
    markLow();
    setClip();
    refreshLoads();
  }

  /* ---------- the section plane ----------
     What lies on its far side is not drawn. It cuts the material, so the cut moves with the structure when it deforms.
     A solid is closed at the cut by faces made from the bricks the plane passes through. */
  function clipStep(a) { var r = (BX[a][1] - BX[a][0]) / 40, e = Math.pow(10, Math.floor(Math.log(r) / Math.LN10)), m = r / e; return (m < 1.5 ? 1 : m < 3 ? 2 : m < 7 ? 5 : 10) * e || 0.01; }
  function clipPos() { var c = S.clip, a = c.axis; return BX[a][0] + c.f * (BX[a][1] - BX[a][0]); }
  function clipText() { var a = S.clip.axis; return 'Section at ' + AX[a] + ' = ' + trim(clipPos(), Math.max(0, Math.min(4, -Math.floor(Math.log(clipStep(a)) / Math.LN10) + 1))) + ' m'; }
  function setClip() {
    var c = S.clip, a = c.axis, p, i;
    if (!(BX[a][1] - BX[a][0] > CEPS)) c.axis = a = BX[1][1] - BX[1][0] > CEPS ? 1 : 0;   // a flat model has nothing to cut across its thickness
    p = clipPos(); CL = !!c.on && !!C; CAPS = []; SC = null;
    if (!CL) return;
    for (i = 0; i < nn; i++) { var v = c.sgn * (W0[3 * i + a] - p); C[i] = v > -CEPS && v < CEPS ? -CEPS : v; }   // a node on the plane is kept, so an edge or end face lying in it can still be seen and tapped
    var sol = SHELL && SK && FEMS.nSolids(EX.model); if (SHELL && !sol) return;
    if (sol) { SC = new Float32Array(SK.nv); for (i = 0; i < SK.nv; i++) SC[i] = C[SK.node[i]]; }   // the solid cells beside the plates are cut with them
    else if (SK) { SC = new Float32Array(SK.nv); for (i = 0; i < SK.nv; i++) { var vs = c.sgn * (SW0[3 * i + a] - p); SC[i] = vs > -CEPS && vs < CEPS ? -CEPS : vs; } }   // and the beams on a wall of cells where the plane passes them
    var cn = sol ? EX.model.solids.conn : EX.model.conn, ne = cn.length / 8, E12 = [0, 1, 1, 2, 2, 3, 3, 0, 4, 5, 5, 6, 6, 7, 7, 4, 0, 4, 1, 5, 2, 6, 3, 7], u = (a + 1) % 3, w = (a + 2) % 3, e, k;
    for (e = 0; e < ne; e++) {
      var pos = 0, neg = 0;
      for (k = 0; k < 8; k++) { if (C[cn[8 * e + k]] > 0) pos++; else neg++; }
      if (!pos || !neg) continue;
      var pts = [], mu = 0, mw = 0;
      for (k = 0; k < 24; k += 2) {
        var la = E12[k], lb = E12[k + 1], na = cn[8 * e + la], nb = cn[8 * e + lb], da = C[na], db = C[nb];
        if ((da > 0) === (db > 0)) continue;
        var t = da / (da - db), pu = W0[3 * na + u] + t * (W0[3 * nb + u] - W0[3 * na + u]), pw = W0[3 * na + w] + t * (W0[3 * nb + w] - W0[3 * na + w]);
        pts.push({ a: na, b: nb, la: 8 * e + la, lb: 8 * e + lb, t: t, u: pu, w: pw }); mu += pu; mw += pw;
      }
      if (pts.length < 3) continue;
      mu /= pts.length; mw /= pts.length;
      pts.forEach(function (q) { q.ang = Math.atan2(q.w - mw, q.u - mu); });
      pts.sort(function (x, y) { return x.ang - y.ang; });
      CAPS.push(pts);
    }
  }
  /* the colour value at a point of a cut face, 0 to 1, as the faces of the skin have it */
  function capT(q) {
    if (TM === 2 && !SHELL) { var cv = ui.cv; return ui.cmap(cv[q.la] + q.t * (cv[q.lb] - cv[q.la])); }
    return TM ? NT[q.a] + q.t * (NT[q.b] - NT[q.a]) : 0;
  }
  var QX = new Float64Array(12), QY = new Float64Array(12), QZ = new Float64Array(12), QT = new Float64Array(12);   // the corners of one cut face: a plane cuts at most twelve sides of a brick
  function capAt(k, q, X, Y, Z) { var a = q.a, b = q.b, t = q.t; QX[k] = X[a] + t * (X[b] - X[a]); QY[k] = Y[a] + t * (Y[b] - Y[a]); QZ[k] = Z[a] + t * (Z[b] - Z[a]); }
  function caps(X, Y, Z, B, style) {
    var col = style === 1 ? pal.ghost : pal.cap, sh = style === 1 ? 0.92 : 0.94, n = B.d[S.clip.axis] * S.clip.sgn;
    if (style === 0) sh = 0.78 + 0.2 * Math.abs(n);
    PIC.clip(null, 0); if (style === 2) PIC.toned(LUT, sh, 255, CAPID); else PIC.flat(col[0] * sh, col[1] * sh, col[2] * sh, 255, CAPID);
    for (var i = 0; i < CAPS.length; i++) {
      var P = CAPS[i], m = P.length, k; if (style === 0 && MARK && MARK.n) { var cc = MARK.on[P[0].la >> 3] ? pal.low : col; PIC.flat(cc[0] * sh, cc[1] * sh, cc[2] * sh, 255, CAPID); }
      for (k = 0; k < m; k++) { capAt(k, P[k], X, Y, Z); QT[k] = style === 2 ? capT(P[k]) : 0; }
      for (k = 1; k < m - 1; k++) PIC.tri(QX, QY, QZ, 0, k, k + 1, QT, 0, k, k + 1);
    }
  }
  /* the edges of the bricks on the cut faces */
  function capLines(X, Y, Z) {
    PIC.clip(null, 0);
    for (var i = 0; i < CAPS.length; i++) {
      var P = CAPS[i], m = P.length, k;
      for (k = 0; k < m; k++) capAt(k, P[k], X, Y, Z);
      for (k = 0; k < m; k++) PIC.line(QX, QY, QZ, k, (k + 1) % m, zeps);
    }
  }
  /* The nodal forces of each load by itself, for the arrows: on says which nodes carry any, n names them in rising order and F holds
     their forces, three each. */
  function refreshLoads() {
    var ex = EX.model.mid ? Object.assign({}, EX, { model: Object.assign({}, EX.model, { mid: null }) }) : EX;   // a corner beside a middle node carries a force against the load: the arrows show the load, so they go by the corners alone
    LV = [];
    CFG.loads.forEach(function (l) {
      var r = EX.byName[l.r]; if (!r || !l.v) return;
      var q = { l: l, r: r, on: null, n: null, F: null };
      if (l.k !== 'q') {
        var F = FEMSX.conditions(ex, { sup: {}, loads: [l], g: 0, mats: CFG.mats }).F, mag = new Float32Array(nn), top = 0, n = 0, i;
        for (i = 0; i < nn; i++) { mag[i] = Math.hypot(F[i * ND], F[i * ND + 1], F[i * ND + 2]); if (mag[i] > top) top = mag[i]; }
        q.on = new Uint8Array(nn); for (i = 0; i < nn; i++) if (mag[i] > 1e-9 * top) { q.on[i] = 1; n++; }
        q.n = new Int32Array(n); q.F = new Float64Array(3 * n); n = 0;
        for (i = 0; i < nn; i++) if (q.on[i]) { q.n[n] = i; q.F[3 * n] = F[i * ND]; q.F[3 * n + 1] = F[i * ND + 1]; q.F[3 * n + 2] = F[i * ND + 2]; n++; }
      }
      LV.push(q);
    });
  }
  /* as many as the solver takes: a node of solid cells alone moves and does not turn */
  function unknowns() { var fix = FEMS.turnsHeld(EX.model, FEMSX.conditions(EX, CFG, true).fix), n = 0; for (var i = 0; i < fix.length; i++) if (!fix[i]) n++; return n; }
  /* 1 a load changed, 2 a support or a value of the model changed: the result goes, and with 2 the vibration modes too */
  /* stop the work that is under way and take its message down. A change of load leaves the vibration modes running, which do not depend on it. */
  function cancelJob(keepModes) { if (!busy || (keepModes && busyKind === 'modes')) return; jobNo++; busy = false; busyKind = ''; endBg(true); FEMMeter.stop('stopped'); hideToast(); }
  /* the job on the second thread is over (stop: end it now, which also ends its worker) */
  function endBg(stop) { var j = bgJob; bgJob = null; clearInterval(workTick); workTick = 0; if (stop && j) j.stop(); }
  function changed(what) {
    rmCancel();
    if (undoCfg) hideToast();   // the Undo on show was for the set-up before this change
    timeOff(); var hot = !!(ui.result && ui.result.heat); ui.result = null; D = null; ui.probe = -1; cancelJob(what === 1);
    if (what !== 1) ui.modes = null;
    if (ui.mode === 'result' || (ui.mode === 'modes' && !ui.modes)) ui.mode = hot ? 'heat' : 'view';   // a change made while the temperatures show goes on from the heat set-up
    if (ui.mode === 'modes') setModeShape();
    refreshLoads(); save(); sync(); draw();
  }

  /* ---------- camera ---------- */
  function basis() {
    var ca = Math.cos(cam.az), sa = Math.sin(cam.az), ce = Math.cos(cam.el), se = Math.sin(cam.el);
    return { r: [-sa, ca, 0], u: [-se * ca, -se * sa, ce], d: [ce * ca, ce * sa, se] };
  }
  function fitView() {
    if (!cw || !nn) return;
    var B = basis(), x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, i;
    for (i = 0; i < nn; i++) {
      var x = W0[3 * i] * B.r[0] + W0[3 * i + 1] * B.r[1], y = W0[3 * i] * B.u[0] + W0[3 * i + 1] * B.u[1] + W0[3 * i + 2] * B.u[2];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    var mx = Math.min(64, 0.17 * cw), my = Math.min(96, 0.3 * ch);   // room for the labels, less of it on a small or a wide and low screen
    cam.s = Math.max(1e-6, Math.min((cw - mx) / Math.max(1e-9, x1 - x0), (ch - my) / Math.max(1e-9, y1 - y0)));
    cam.ox = cw / 2 - cam.s * (x0 + x1) / 2; cam.oy = ch / 2 + cam.s * (y0 + y1) / 2; cam.fitted = true; cam.auto = true;
  }
  function zoomAt(x, y, k) {
    var base = Math.min(cw, ch) / size, s = clamp(cam.s * k, base * 0.15, base * 60); k = s / cam.s; cam.s = s; cam.auto = false;
    cam.ox = x - (x - cam.ox) * k; cam.oy = y - (y - cam.oy) * k;
  }
  function project(W, B, X, Y, Z, count) {
    var s = cam.s * rs, ox = cam.ox * rs, oy = cam.oy * rs, r = B.r, u = B.u, d = B.d, N = count === undefined ? nn : count;
    for (var i = 0, j = 0; i < N; i++, j += 3) {
      var x = W[j], y = W[j + 1], z = W[j + 2];
      X[i] = ox + s * (x * r[0] + y * r[1]); Y[i] = oy - s * (x * u[0] + y * u[1] + z * u[2]); Z[i] = x * d[0] + y * d[1] + z * d[2];
    }
  }

  /* ---------- drawing: the picture (draw3.js), then labels and symbols on top ---------- */
  function palette() {
    var dark = !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    pal = dark ? { dry: [168, 175, 188], ghost: [64, 72, 88], text: '#9aa3b2', strong: '#e6e8ec', accent: '#5b8dff', sup: '#2dd4bf', load: '#f87171', halo: '#0e1116', acc3: [91, 141, 255], sup3: [45, 212, 191], load3: [248, 113, 113], cap: [150, 128, 104], low: [192, 100, 240] }
      : { dry: [205, 210, 218], ghost: [208, 213, 221], text: '#6b7280', strong: '#111827', accent: '#2563eb', sup: '#0f766e', load: '#dc2626', halo: '#f6f7f9', acc3: [37, 99, 235], sup3: [15, 118, 110], load3: [220, 38, 38], cap: [196, 172, 140], low: [168, 60, 220] };
  }
  /* the colour of each named face in the plain picture: picked, held, loaded, or offered for a tap */
  function tints() {
    var out = [pal.dry], heat = ui.mode === 'heat', pick = heat || ((ui.mode === 'support' || ui.mode === 'load') && ui.pk === 'part');
    function mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
    EX.regions.forEach(function (r) {
      var c = pal.dry;
      if (r.type === 'face') {
        var l = loadOn(r.name), offered = offer(r), hb = heat ? heatOn(r.name) : null;
        if (hb) c = mix(c, hb.k === 'h' ? pal.sup3 : pal.load3, 0.36);   // heat set-up: warm colour for what heats, cool for what cools
        if (!heat && CFG.sup[r.name]) c = mix(c, pal.sup3, 0.42);
        if (!heat && l && l.v) c = mix(c, pal.load3, 0.26);
        if (offered) c = mix(c, pal.acc3, 0.12);
        if (pick && ui.sel === r.name) c = mix(pal.dry, pal.acc3, 0.5);
      }
      out.push(c);
    });
    return out;
  }
  /* style: 0 plain, 1 ghost of the original shape, 2 coloured by the result */
  function raster(W, X, Y, Z, B, style) {
    var d = B.d, lx = 0.3 * B.r[0] + 0.6 * B.u[0] + 0.74 * d[0], ly = 0.3 * B.r[1] + 0.6 * B.u[1] + 0.74 * d[1], lz = 0.3 * B.r[2] + 0.6 * B.u[2] + 0.74 * d[2];
    var RC = style === 0 ? tints() : null, i, t = style === 2, low = style === 0 && MARK && MARK.n ? MARK.on : null;
    PIC.clip(CL ? C : null, 0);
    for (i = 0; i < nF; i++) {
      var o = 4 * i, a = FN[o], b = FN[o + 1], c = FN[o + 2], e = FN[o + 3], a3 = 3 * a, b3 = 3 * b, c3 = 3 * c, e3 = 3 * e;
      var ux = W[c3] - W[a3], uy = W[c3 + 1] - W[a3 + 1], uz = W[c3 + 2] - W[a3 + 2], vx = W[e3] - W[b3], vy = W[e3 + 1] - W[b3 + 1], vz = W[e3 + 2] - W[b3 + 2];
      var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, nl = Math.sqrt(nx * nx + ny * ny + nz * nz); if (!(nl > 0)) continue;
      var face = nx * d[0] + ny * d[1] + nz * d[2], back = face <= 0;
      if (back) { if (!SHELL && !CL) continue; nx = -nx; ny = -ny; nz = -nz; }   // a shell is seen from both sides; a cut solid shows the inside of its skin round the cut
      var sh = 0.56 + 0.44 * Math.max(0, (nx * lx + ny * ly + nz * lz) / nl), col = style === 1 ? pal.ghost : low && low[FV[o] >> 3] ? pal.low : style === 0 ? RC[FR[i] + 1] : pal.dry;
      if (style === 1) sh = 0.86 + 0.14 * sh; else if (style === 2) sh = 0.8 + 0.2 * (sh - 0.56) / 0.44; else if (back) sh *= 0.9;   // result colours are shaded only lightly, so they still match the scale
      if (CL && C[a] > 0 && C[b] > 0 && C[c] > 0 && C[e] > 0) continue;   // all of it cut away
      if (t) PIC.toned(LUT, sh, 255, FID[i]); else PIC.flat(col[0] * sh, col[1] * sh, col[2] * sh, 255, FID[i]);
      PIC.tri(X, Y, Z, a, b, c, FT, o, o + 1, o + 2); PIC.tri(X, Y, Z, a, c, e, FT, o, o + 2, o + 3);
    }
    if (CL && CAPS.length) caps(X, Y, Z, B, style);
    if (SK) { if (W === W1) rasterSkin(SW1, SX1, SY1, SZ1, B, style); else rasterSkin(SW0, SX0, SY0, SZ0, B, style); }
  }
  /* The parts that are not elements, in the same picture and behind or in front of the mesh as they really are.
     A beam is coloured by the result where it has a value there; a link, a spring or a mass keeps its own colour. */
  function rasterSkin(W, X, Y, Z, B, style) {
    var d = B.d, lx = 0.3 * B.r[0] + 0.6 * B.u[0] + 0.74 * d[0], ly = 0.3 * B.r[1] + 0.6 * B.u[1] + 0.74 * d[1], lz = 0.3 * B.r[2] + 0.6 * B.u[2] + 0.74 * d[2];
    var Q = SK.quad, KC = [[pal.dry[0] * 0.9 + pal.acc3[0] * 0.1, pal.dry[1] * 0.9 + pal.acc3[1] * 0.1, pal.dry[2] * 0.9 + pal.acc3[2] * 0.1], pal.cap, pal.acc3, [96, 102, 116], pal.sup3, pal.dry], q;
    PIC.clip(null, 0); var cutS = CL && SC, on = false;   // the beams and other parts are drawn whole: the plane cuts the mesh, the solid cells and the beams that say so (cut)
    for (q = 0; q < SK.ql.length; q++) {
      if (cutS && on !== (SK.kind[q] === 5 || (SK.ql[q] >= 0 && EX.model.lines[SK.ql[q]].cut === true))) { on = !on; PIC.clip(on ? SC : null, 0); }
      var o = 4 * q, a = Q[o], b = Q[o + 1], c = Q[o + 2], e = Q[o + 3], a3 = 3 * a, b3 = 3 * b, c3 = 3 * c, e3 = 3 * e;
      var ux = W[c3] - W[a3], uy = W[c3 + 1] - W[a3 + 1], uz = W[c3 + 2] - W[a3 + 2], vx = W[e3] - W[b3], vy = W[e3 + 1] - W[b3 + 1], vz = W[e3 + 2] - W[b3 + 2];
      var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, nl = Math.sqrt(nx * nx + ny * ny + nz * nz); if (!(nl > 0)) continue;
      var back = nx * d[0] + ny * d[1] + nz * d[2] <= 0;
      if (back) { nx = -nx; ny = -ny; nz = -nz; }   // a tube is open at its ends: its inside shows too
      var sh = 0.56 + 0.44 * Math.max(0, (nx * lx + ny * ly + nz * lz) / nl), col = style === 1 ? pal.ghost : KC[SK.kind[q]];
      var t = style === 2 && ST[a] === ST[a] && ST[b] === ST[b] && ST[c] === ST[c] && ST[e] === ST[e];   // NaN: no value there
      if (style === 1) sh = 0.86 + 0.14 * sh; else if (t) sh = 0.8 + 0.2 * (sh - 0.56) / 0.44; else if (back) sh *= 0.9;
      if (t) PIC.toned(LUT, sh, 255, SKID); else PIC.flat(col[0] * sh, col[1] * sh, col[2] * sh, 255, SKID);
      PIC.tri(X, Y, Z, a, b, c, ST, a, b, c); PIC.tri(X, Y, Z, a, c, e, ST, a, c, e);
    }
  }
  /* the element edges, kept only where they lie on what is in front */
  function meshLines(X, Y, Z) {
    PIC.clip(CL ? C : null, 0);
    for (var q = 0; q < EL.length; q += 2) { if (CL && C[EL[q]] > 0 && C[EL[q + 1]] > 0) continue; PIC.line(X, Y, Z, EL[q], EL[q + 1], zeps); }
    if (CL && CAPS.length) capLines(X, Y, Z);
    if (SK && SK.edge.length) {   // the edges of the solid cells drawn with the parts
      var mv = X === X1, sx = mv ? SX1 : SX0, sy2 = mv ? SY1 : SY0, sz = mv ? SZ1 : SZ0, E2 = SK.edge;
      PIC.clip(CL ? SC : null, 0);
      for (q = 0; q < E2.length; q += 2) PIC.line(sx, sy2, sz, E2[q], E2[q + 1], zeps);
    }
  }
  function showing() { return !!D && ((ui.mode === 'result' && !!ui.result) || (ui.mode === 'modes' && !!ui.modes)); }
  function draw() { if (raf < 0) stopRaf(); if (raf || !ui.on) return; if (window.requestAnimationFrame) raf = window.requestAnimationFrame(frame); else raf = setTimeout(frame, 16); }
  function stopRaf() { if (raf < 0) clearTimeout(-raf); else if (raf) { if (window.cancelAnimationFrame) window.cancelAnimationFrame(raf); else clearTimeout(raf); } raf = 0; }
  function drawNow() { stopRaf(); frame(clock()); }
  function frame(now) {
    raf = 0; if (!ui.on || !img || !EX) return;
    now = now || clock();
    var more = !!FLY && flyStep(clock()), B = basis(), def = showing(), i, f = 1, t0 = clock();
    var hot = def && ui.mode === 'result' && !!ui.result.heat;   // temperatures move nothing: one picture, in colour
    if (hot) ui.anim = 1;
    else if (def) {
      if (ui.mode === 'modes') { if (!calm && ui.play) { f = Math.sin(2 * PI * (now - animT0) / 1700); more = true; } }
      else if (ui.anim < 1) { ui.anim = calm ? 1 : clamp((now - animT0) / 900, 0, 1); f = 1 - Math.pow(1 - ui.anim, 3); more = more || ui.anim < 1; }
    }
    zeps = 2.5 / (cam.s * rs) + 1e-6 * size;
    project(W0, B, X0, Y0, Z0);
    if (SK) project(SW0, B, SX0, SY0, SZ0, SK.nv);
    if (def && !hot) {
      /* the grey original does not change while the shape moves over it, so its picture is kept until the view changes */
      var key = [S.id, S.level, cam.az, cam.el, cam.s, cam.ox, cam.oy, bw, bh, pal.ghost[0], CL, S.clip.axis, S.clip.f, S.clip.sgn].join(',');
      if (ghost && ghostKey === key) PIC.put(ghost);
      else { PIC.clear(); raster(W0, X0, Y0, Z0, B, 1); PIC.outline(); PIC.marks(1, 0.8); ghost = PIC.keep(); ghostKey = key; }
      PIC.layer();
      var k = f * (ui.mode === 'modes' ? size * 0.05 * ui.amp : ui.scale);
      for (i = 0; i < 3 * nn; i++) W1[i] = W0[i] + k * D[i];
      project(W1, B, X1, Y1, Z1);
      if (SK) { for (i = 0; i < 3 * SK.nv; i++) SW1[i] = SW0[i] + k * SD[i]; if (SK.foot && k) for (i = 0; i < 3 * SK.nv; i++) SW1[i] += SK.foot[i]; project(SW1, B, SX1, SY1, SZ1, SK.nv); }
      raster(W1, X1, Y1, Z1, B, 2); if (S.mesh) meshLines(X1, Y1, Z1); PIC.outline(); PIC.marks(0.8, 0.55);
      XS = X1; YS = Y1; ZS = Z1;
    } else { PIC.clear(); raster(W0, X0, Y0, Z0, B, hot ? 2 : 0); if (S.mesh) meshLines(X0, Y0, Z0); PIC.outline(); PIC.marks(0.84, 0.55); XS = X0; YS = Y0; ZS = Z0; }
    PIC.show(rctx);
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, ov.width, ov.height);
    ctx.setTransform(os, 0, 0, os, 0, 0);
    overlays(B, def);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    /* a moving picture is drawn about 30 times a second at most, which is smooth enough and keeps the phone cool */
    if (more && !paused) { var wait = 33 - (clock() - t0); if (wait > 4 && window.requestAnimationFrame) { if (!raf) raf = -setTimeout(function () { raf = 0; draw(); }, wait - 4); } else draw(); }
  }
  function sx(v) { return XS[v] / rs; }
  function sy(v) { return YS[v] / rs; }
  /* is this node in front in the picture as it is drawn now */
  function vis(n) {
    if (CL && C[n] > 0) return false; var x = XS[n] | 0, y = YS[n] | 0; if (x < 0 || y < 0 || x >= bw || y >= bh) return false;
    var o = y * bw + x;
    return ZS[n] >= zb[o] - 2 * zeps || (!!LN && LN[n] > 0 && !(BN && BN[n]) && idb[o] === SKID);   // a node of a beam sits inside the tube drawn for it: it counts as seen where its own tube is in front. A node of a solid cell lies on its faces and is seen by its depth alone
  }
  function font(px, bold) { ctx.font = (bold ? '600 ' : '') + px + 'px -apple-system, system-ui, "Segoe UI", Roboto, sans-serif'; }
  function label(txt, x, y, col, align, plain) {
    font(12, !plain); ctx.textAlign = align || 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    ctx.strokeStyle = pal.halo; ctx.lineWidth = 3.5; ctx.strokeText(txt, x, y); ctx.fillStyle = col; ctx.fillText(txt, x, y);
  }
  /* a name with a second line under it, kept on the screen; r makes it a place to tap */
  function tag(a, b, x, y, col, r) {
    font(12, true); var w = ctx.measureText(a).width; if (b) { font(12, false); w = Math.max(w, ctx.measureText(b).width); }
    var h = b ? 30 : 16, x0, y0, j, k, free;
    x = clamp(x, 6 + w / 2, cw - 6 - w / 2);
    /* move it down or up by its own height until it is clear of the labels already there */
    for (k = 0; k < 7; k++) {
      y0 = clamp(y + (k % 2 ? 1 : -1) * ((k + 1) >> 1) * (h + 2), 12, ch - (b ? 26 : 12)); x0 = x - w / 2; free = true;
      for (j = 0; j < placed.length; j++) { var q = placed[j]; if (x0 < q[2] && x0 + w > q[0] && y0 - 8 < q[3] && y0 - 8 + h > q[1]) { free = false; break; } }
      if (free) break;
    }
    if (!free) {   // no room above or below: try beside it, which a wide and low screen has
      for (k = 1; k < 7 && !free; k++) {
        var xs = clamp(x + (k % 2 ? 1 : -1) * ((k + 1) >> 1) * (w * 0.6 + 14), 6 + w / 2, cw - 6 - w / 2); y0 = clamp(y, 12, ch - (b ? 26 : 12)); x0 = xs - w / 2; free = true;
        for (j = 0; j < placed.length; j++) { var q2 = placed[j]; if (x0 < q2[2] && x0 + w > q2[0] && y0 - 8 < q2[3] && y0 - 8 + h > q2[1]) { free = false; break; } }
        if (free) x = xs;
      }
      if (!free) y0 = clamp(y, 12, ch - (b ? 26 : 12));
    }
    y = y0; placed.push([x - w / 2, y - 8, x + w / 2, y - 8 + h]);
    label(a, x, y, col); if (b) label(b, x, y + 14, col, 'center', true);
    if (r) hits.push({ x0: x - w / 2 - 8, x1: x + w / 2 + 8, y0: y - 12, y1: y + (b ? 26 : 12), r: r });
  }
  function arrow(x0, y0, x1, y1, col, dbl, w) {
    var dx = x1 - x0, dy = y1 - y0, l = Math.sqrt(dx * dx + dy * dy); if (!(l > 0.5)) return; dx /= l; dy /= l;
    function head(x, y, sz) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - dx * sz - dy * sz * 0.5, y - dy * sz + dx * sz * 0.5); ctx.lineTo(x - dx * sz + dy * sz * 0.5, y - dy * sz - dx * sz * 0.5); ctx.closePath(); ctx.fill(); }
    var hs = Math.min(9, l * 0.6);
    ctx.lineCap = 'round';
    ctx.strokeStyle = pal.halo; ctx.lineWidth = (w || 2.2) + 2.4; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1 - dx * hs * 0.6, y1 - dy * hs * 0.6); ctx.stroke();
    ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = w || 2.2; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1 - dx * hs * 0.6, y1 - dy * hs * 0.6); ctx.stroke();
    head(x1, y1, hs); if (dbl) head(x1 - dx * hs * 0.8, y1 - dy * hs * 0.8, hs);
  }
  /* a direction in the model as it looks on the screen: [right, down, towards the eye] */
  function onScreen(B, v) { return [v[0] * B.r[0] + v[1] * B.r[1] + v[2] * B.r[2], -(v[0] * B.u[0] + v[1] * B.u[1] + v[2] * B.u[2]), v[0] * B.d[0] + v[1] * B.d[1] + v[2] * B.d[2]]; }
  /* the visible node nearest the middle of what can be seen of a region, or -1 */
  function anchor(r, ok) {
    var nodes = r.nodes, step = Math.max(1, (nodes.length / 300) | 0), mx = 0, my = 0, c = 0, i, n, best = -1, bd = Infinity;
    for (i = 0; i < nodes.length; i += step) { n = nodes[i]; if ((ok && !ok(n)) || !vis(n)) continue; mx += XS[n]; my += YS[n]; c++; }
    if (!c) return -1; mx /= c; my /= c;
    for (i = 0; i < nodes.length; i += step) { n = nodes[i]; if ((ok && !ok(n)) || !vis(n)) continue; var q = (XS[n] - mx) * (XS[n] - mx) + (YS[n] - my) * (YS[n] - my); if (q < bd) { bd = q; best = n; } }
    return best;
  }
  /* where a named edge or face is in the picture: the middle of what can be seen of it. A face that is turned away or covered is given at its rim, marked as behind. */
  function spot(r) {
    if (!r) return null;
    if (r.type === 'face') {
      var list = RF[EX.regions.indexOf(r)] || [], step = Math.max(1, (list.length / 400) | 0), pts = [], mx = 0, my = 0, i, k, best = 0, bd = Infinity;
      for (i = 0; i < list.length; i += step) {
        var o = 4 * list[i], x = 0, y = 0, z = 0;
        for (k = 0; k < 4; k++) { x += XS[FN[o + k]] / 4; y += YS[FN[o + k]] / 4; z += ZS[FN[o + k]] / 4; }
        var px = x | 0, py = y | 0; if (px < 0 || py < 0 || px >= bw || py >= bh) continue;
        var q = py * bw + px; if (idb[q] !== FID[list[i]] || z < zb[q] - 2 * zeps) continue;
        pts.push(x, y); mx += x; my += y;
      }
      if (pts.length) {
        mx /= pts.length / 2; my /= pts.length / 2;
        for (i = 0; i < pts.length; i += 2) { var d = (pts[i] - mx) * (pts[i] - mx) + (pts[i + 1] - my) * (pts[i + 1] - my); if (d < bd) { bd = d; best = i; } }
        return { x: pts[best] / rs, y: pts[best + 1] / rs, behind: false };
      }
    }
    var a = anchor(r); return a < 0 ? null : { x: sx(a), y: sy(a), behind: r.type === 'face' };
  }
  /* the part of an edge that is in front, as one path; false when none of it is */
  function edgePath(r) {
    var s = r.segs, any = false; ctx.beginPath();
    for (var i = 0; i < s.length; i += 2) if (vis(s[i]) && vis(s[i + 1])) { ctx.moveTo(sx(s[i]), sy(s[i])); ctx.lineTo(sx(s[i + 1]), sy(s[i + 1])); any = true; }
    return any;
  }
  function unitOf(k) { return k === 'p' ? (SHELL ? 'kPa' : 'MPa') : k === 'f' ? 'kN' : k === 'w' ? 'kPa' : k === 'h' ? 'm' : 'kN·m'; }
  function factor(k) { return k === 'p' ? (SHELL ? 1e3 : 1e6) : k === 'h' ? 1 : 1e3; }
  function shown(l) { return l.k === 'h' ? l.top : l.v / factor(l.k); }
  function loadText(l) { var v = n3(Math.abs(shown(l))); return l.k === 'h' ? 'Sea water to ' + n3(l.top) + ' m' : l.k === 'w' ? v + ' kPa weight' : v + ' ' + unitOf(l.k); }
  function supText(r) { var s = FEMSX.supportOf(r, CFG.sup[r.name]); return s ? s.label : 'Free'; }
  function drawLoads(B) {
    LV.forEach(function (q) {
      var l = q.l, r = q.r, col = pal.load, i, n;
      if (l.k === 'q') {   // a torque: a double arrow along the axis of the ring, from its middle
        if (CL && r.nodes.every(function (p) { return C[p] > 0; })) return;   // its ring is cut away
        var c = [0, 0, 0]; r.nodes.forEach(function (p) { c[0] += W0[3 * p] / r.nodes.length; c[1] += W0[3 * p + 1] / r.nodes.length; c[2] += W0[3 * p + 2] / r.nodes.length; });
        var e = [0, 0, 0]; e[r.axis || 0] = l.v < 0 ? -1 : 1; var sd = onScreen(B, e), o = onScreen(B, c), x = cam.ox + cam.s * o[0], y = cam.oy + cam.s * o[1], len = Math.hypot(sd[0], sd[1]);
        if (len > 0.18) { arrow(x, y, x + sd[0] / len * 46, y + sd[1] / len * 46, col, true); tag(loadText(l), '', x + sd[0] / len * 56, y + sd[1] / len * 56 - 12, col); } else tag(loadText(l) + ' about ' + AX[r.axis || 0], '', x, y, col);
        return;
      }
      function loaded(p) { return q.on[p] === 1; }
      var a = anchor(r, loaded); if (a < 0) return;
      var picks = [a];
      if (l.k !== 'f') {   // a spread load: a few arrows, well apart
        var step = Math.max(1, (r.nodes.length / 300) | 0), cand = [], gap = 52 * rs;
        for (i = 0; i < r.nodes.length; i += step) { n = r.nodes[i]; if (loaded(n) && vis(n)) cand.push(n); }
        while (picks.length < 6) {
          var best = -1, bd = gap * gap;
          for (i = 0; i < cand.length; i++) { n = cand[i]; var m = Infinity; for (var j = 0; j < picks.length; j++) { var p = picks[j], dd = (XS[n] - XS[p]) * (XS[n] - XS[p]) + (YS[n] - YS[p]) * (YS[n] - YS[p]); if (dd < m) m = dd; } if (m > bd) { bd = m; best = n; } }
          if (best < 0) break; picks.push(best);
        }
      }
      var zlo = Infinity; if (l.k === 'h') r.nodes.forEach(function (p) { zlo = Math.min(zlo, W0[3 * p + 2]); });
      picks.forEach(function (p, ix) {
        var o = 3 * q.n.indexOf(p), sd = onScreen(B, [q.F[o], q.F[o + 1], q.F[o + 2]]), fl = Math.hypot(sd[0], sd[1], sd[2]), x = sx(p), y = sy(p), l2 = Math.hypot(sd[0], sd[1]) / fl;
        var len = l.k === 'f' ? 46 : 28; if (l.k === 'h') len = 10 + 26 * clamp((l.top - W0[3 * p + 2]) / Math.max(1e-9, l.top - zlo), 0, 1);
        var txt = ix === 0 && ui.mode !== 'support' ? loadText(l) : '';
        if (l2 < 0.2) {   // towards the eye or away from it
          ctx.strokeStyle = pal.halo; ctx.lineWidth = 4.2; ctx.beginPath(); ctx.arc(x, y, 6, 0, 2 * PI); ctx.stroke();
          ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 6, 0, 2 * PI); ctx.stroke();
          if (sd[2] > 0) { ctx.beginPath(); ctx.arc(x, y, 2.2, 0, 2 * PI); ctx.fill(); } else { ctx.beginPath(); ctx.moveTo(x - 4, y - 4); ctx.lineTo(x + 4, y + 4); ctx.moveTo(x + 4, y - 4); ctx.lineTo(x - 4, y + 4); ctx.stroke(); }
          if (txt) tag(txt, '', x, y - 18, col);
        } else {
          var ux = sd[0] / fl / l2, uy = sd[1] / fl / l2;
          arrow(x - ux * len, y - uy * len, x, y, col, false, l.k === 'f' ? 2.6 : 1.8);
          if (txt) tag(txt, '', x - ux * (len + 10) + (ux < -0.3 ? 24 : ux > 0.3 ? -24 : 0), y - uy * (len + 12), col);
        }
      });
    });
    drawPsup(B); drawSel(B); drawPicks(B);
    if (CFG.g) { arrow(18 + insL, 14, 18 + insL, 36, pal.load, false, 2); label('Own weight', 30 + insL, 25, pal.load, 'left'); }
    if (EX.sea) label(EX.sea.name, (CFG.g ? 30 : 12) + insL, CFG.g ? 43 : 25, pal.load, 'left');
  }
  /* loads placed on one node, element edge or element face: the spot marked, an arrow along the force and its size */
  /* a pressure shown with the unit that suits its size */
  function presText(v) { var a = Math.abs(v); return a >= 1e6 ? n3(v / 1e6) + ' MPa' : a >= 1e3 ? n3(v / 1e3) + ' kPa' : n3(v) + ' Pa'; }
  /* placed loads: each one drawn with its arrow; loads that are alike are named once, near the middle of the group, with how many there are */
  function drawPicks(B) {
    var groups = {}, NOUN = { n: ['node', 'nodes'], e: ['edge', 'edges'], f: ['face', 'faces'] };
    function note(key, txt, t, x, y, col) { var g = groups[key] || (groups[key] = { txt: txt, t: t, col: col, xs: [] }); g.xs.push([x, y]); }
    pts().forEach(function (p) {
      var e = entOf(p); if (!e) return;
      var col = pal.load, at = scr(B, p.at), k;
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      var none = p.d === 'w' && !(FEMSX.windOn(EX, p, e).f > 1e-12);
      if (p.t === 'e') {
        var a = scr(B, nodeAt(e.a)), b = scr(B, nodeAt(e.b));
        ctx.strokeStyle = pal.halo; ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
        ctx.strokeStyle = col; ctx.lineWidth = 4; ctx.stroke();
      } else if (p.t === 'f') {
        ctx.beginPath(); for (k = 0; k < 4; k++) { var q = scr(B, nodeAt(e.q[k])); if (k) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); } ctx.closePath();
        if (none) { ctx.setLineDash([4, 4]); ctx.strokeStyle = col; ctx.lineWidth = 1.2; ctx.stroke(); ctx.setLineDash([]); }
        else { ctx.globalAlpha = 0.28; ctx.fillStyle = col; ctx.fill(); ctx.globalAlpha = 1; ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.stroke(); }
      } else { ctx.fillStyle = pal.halo; ctx.beginPath(); ctx.arc(at[0], at[1], 5.5, 0, 2 * PI); ctx.fill(); ctx.fillStyle = col; ctx.beginPath(); ctx.arc(at[0], at[1], 3.5, 0, 2 * PI); ctx.fill(); }
      if (none) { if (ui.mode === 'load') note('none', 'no wind', 'f', at[0], at[1], pal.dim || pal.strong); return; }
      var u = FEMSX.pickDir(EX, p, e), sd = onScreen(B, u), l2 = Math.hypot(sd[0], sd[1]), txt = ui.mode === 'support' ? '' : pickText(p);
      if (l2 < 0.2) {   // towards the eye or away from it
        ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(at[0], at[1], 7, 0, 2 * PI); ctx.stroke();
        if (txt) note(p.t + '|' + txt, txt, p.t, at[0], at[1] - 20, col);
        return;
      }
      var ux = sd[0] / l2, uy = sd[1] / l2, len = p.t === 'n' ? 46 : 36;
      arrow(at[0] - ux * len, at[1] - uy * len, at[0], at[1], col, false, p.t === 'n' ? 2.6 : 2);
      if (txt) note(p.t + '|' + txt, txt, p.t, at[0] - ux * (len + 10) + (ux < -0.3 ? 24 : ux > 0.3 ? -24 : 0), at[1] - uy * (len + 12), col);
    });
    Object.keys(groups).forEach(function (key) {
      var g = groups[key], n = g.xs.length, cx = 0, cy = 0, best = g.xs[0], bd = Infinity;
      g.xs.forEach(function (q) { cx += q[0] / n; cy += q[1] / n; });
      g.xs.forEach(function (q) { var d = Math.hypot(q[0] - cx, q[1] - cy); if (d < bd) { bd = d; best = q; } });
      tag(n > 1 ? g.txt + ', ' + n + ' ' + NOUN[g.t][1] : g.txt, '', best[0], best[1] - (key === 'none' ? 14 : 0), g.col);
    });
  }
  /* ---------- the textbook symbols of supports, the same as on the other screens (FEMSym) ---------- */
  var PSUPM = { fix: 63, pin: 7, x: 1, y: 2, z: 4 };   // what a support on picked nodes holds, as PSUP in models3s.js
  /* the side of the model a support stands on: from the middle of the model's box out to the point c, along the axis it is furthest
     out on (for its size that way); straight down for a support in the middle */
  function outAxis(c) {
    var a, best = -1, e = [0, 0, -1];
    for (a = 0; a < 3; a++) { var h = (BX[a][1] - BX[a][0]) / 2, d = h > 1e-9 * size ? (c[a] - (BX[a][0] + BX[a][1]) / 2) / h : 0; if (Math.abs(d) > best) { best = Math.abs(d); e = [0, 0, 0]; e[a] = d < 0 ? -1 : 1; } }
    return best > 0.2 ? e : [0, 0, -1];
  }
  function axisOut(a, c) { var e = [0, 0, 0]; e[a] = c[a] - (BX[a][0] + BX[a][1]) / 2 > 1e-6 * size ? 1 : -1; return e; }
  /* which symbol a support gets from what it holds (bits 0 to 2 the moves along x, y and z, bits 3 to 5 the turns), and the way it
     stands: fixed as a wall on the side of the model it holds, pinned on the ground below as on the other screens, a roller along the
     one move it holds, a roller below where it holds the up and down move and one more (as a simply supported end is drawn), and
     otherwise a guide along the move it leaves free */
  function supSym(key, m, c) {
    var t = m & 7, n = (t & 1) + (t >> 1 & 1) + (t >> 2 & 1);
    if (!n) return null;
    if (key === 'fix' || (SHELL && (m & 63) === 63)) return { k: 'fixed', u: outAxis(c) };
    if (n === 3) return { k: 'pin', u: [0, 0, -1] };
    if (n === 1) return { k: 'roller', u: axisOut(t === 1 ? 0 : t === 2 ? 1 : 2, c) };
    if (t & 4) return { k: 'roller', u: [0, 0, -1] };
    var e = [0, 0, 0]; e[!(t & 1) ? 0 : !(t & 2) ? 1 : 2] = 1; return { k: 'guide', u: e };
  }
  /* where on a held set of nodes its symbol goes: the node nearest its middle on screen, and when it is long two more a fifth of the
     way in from its far ends, so that two held edges that meet at a corner do not put theirs on one another */
  function symAt(ns) {
    var seen = ns.filter(vis); if (seen.length) ns = seen;
    if (!ns.length) return [];
    var mx = 0, my = 0, i, n = ns.length, near = ns[0], nd = Infinity, a = ns[0], ad = -1, b = ns[0], bd = -1;
    for (i = 0; i < n; i++) { mx += sx(ns[i]) / n; my += sy(ns[i]) / n; }
    for (i = 0; i < n; i++) { var d = Math.hypot(sx(ns[i]) - mx, sy(ns[i]) - my); if (d < nd) { nd = d; near = ns[i]; } if (d > ad) { ad = d; a = ns[i]; } }
    for (i = 0; i < n; i++) { var e = Math.hypot(sx(ns[i]) - sx(a), sy(ns[i]) - sy(a)); if (e > bd) { bd = e; b = ns[i]; } }
    if (bd <= 70) return [near];
    function at(f) { var x = sx(a) + f * (sx(b) - sx(a)), y = sy(a) + f * (sy(b) - sy(a)), q = ns[0], qd = Infinity; ns.forEach(function (m) { var d = Math.hypot(sx(m) - x, sy(m) - y); if (d < qd) { qd = d; q = m; } }); return q; }
    return [near, at(0.2), at(0.8)];
  }
  function drawSym(B, s, ns) {
    if (!s || !window.FEMSym) return;
    var d = onScreen(B, s.u), L = Math.hypot(d[0], d[1]), dir;
    if (L > 0.3) dir = [d[0] / L, d[1] / L];
    else if (s.k === 'guide') dir = [0, 1];
    else { d = onScreen(B, [0, 0, -1]); L = Math.hypot(d[0], d[1]); dir = L > 0.3 ? [d[0] / L, d[1] / L] : [0, 1]; }   // seen end on: it stands below
    var faint = !ns.some(vis);   // none of its nodes can be seen, as inside a column: all drawn faint
    symAt(ns).forEach(function (n) {
      var x = sx(n), y = sy(n);
      ctx.globalAlpha = faint || (CL && C[n] > 0) ? 0.3 : 1;   // faint where the section has taken it away
      FEMSym.draw(ctx, s.k, x, y, { dir: dir, col: pal.sup, halo: pal.halo, bg: pal.halo });
      placed.push([x - 18 + 18 * Math.min(0, dir[0]), y - 18 + 18 * Math.min(0, dir[1]), x + 18 + 18 * Math.max(0, dir[0]), y + 18 + 18 * Math.max(0, dir[1])]);   // the names of parts keep clear of it
    });
    ctx.globalAlpha = 1;
  }
  function mid(ns) { var c = [0, 0, 0], X = EX.model.X, n = ns.length; ns.forEach(function (i) { c[0] += X[3 * i] / n; c[1] += X[3 * i + 1] / n; c[2] += X[3 * i + 2] / n; }); return c; }
  /* the held edges and faces, each with its symbol */
  function drawRegionSyms(B) {
    EX.regions.forEach(function (r) {
      var s = FEMSX.supportOf(r, CFG.sup[r.name]); if (!s || !r.nodes || !r.nodes.length) return;
      drawSym(B, supSym(s.k, s.m, mid(r.nodes)), r.nodes);
    });
  }
  /* supports on picked nodes, edges and faces: their nodes marked, and what holds them in Support */
  function drawPsup(B) {
    var sg = {};
    psups().forEach(function (s) {
      var e = entOf(s); if (!e) return;
      var ns = FEMSX.pickNodes(e), at = scr(B, s.at), k;
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      if (s.t === 'e' || s.t === 'f') {
        ctx.beginPath(); ns.forEach(function (n, j) { var q = scr(B, nodeAt(n)); if (j) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); }); if (s.t === 'f') ctx.closePath();
        ctx.strokeStyle = pal.halo; ctx.lineWidth = 6.5; ctx.stroke(); ctx.strokeStyle = pal.sup; ctx.lineWidth = 3.4; ctx.stroke();
      }
      ns.forEach(function (n) { var q = scr(B, nodeAt(n)); ctx.fillStyle = pal.halo; ctx.fillRect(q[0] - 5.5, q[1] - 5.5, 11, 11); ctx.fillStyle = pal.sup; ctx.fillRect(q[0] - 3.5, q[1] - 3.5, 7, 7); });
      drawSym(B, supSym(s.k, PSUPM[s.k] || 0, mid(ns)), ns);
      if (ui.mode === 'support') { var g = sg[s.k] || (sg[s.k] = []); g.push([at[0], at[1] + 18]); }
    });
    Object.keys(sg).forEach(function (k) { var L = sg[k], n = L.length, cx = 0, cy = 0, best = L[0], bd = Infinity; L.forEach(function (q) { cx += q[0] / n; cy += q[1] / n; }); L.forEach(function (q) { var d = Math.hypot(q[0] - cx, q[1] - cy); if (d < bd) { bd = d; best = q; } }); tag(n > 1 ? SUPK[k] + ', ' + n : SUPK[k], '', best[0], best[1], pal.sup); });
  }
  /* what is selected, in the accent colour, and the box being dragged */
  function drawSel(B) {
    var showing = ui.mode === 'select' || ((ui.mode === 'support' || ui.mode === 'load') && ui.pk === 'sel');
    if (showing) curSel().forEach(function (h) {
      var e = entOf(h); if (!e) return;
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      if (h.t === 'n') { var q = scr(B, h.at); ctx.strokeStyle = pal.halo; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(q[0], q[1], 7, 0, 2 * PI); ctx.stroke(); ctx.strokeStyle = pal.accent; ctx.lineWidth = 2.6; ctx.stroke(); return; }
      ctx.beginPath(); FEMSX.pickNodes(e).forEach(function (n, j) { var q2 = scr(B, nodeAt(n)); if (j) ctx.lineTo(q2[0], q2[1]); else ctx.moveTo(q2[0], q2[1]); });
      if (h.t === 'f') { ctx.closePath(); ctx.globalAlpha = 0.32; ctx.fillStyle = pal.accent; ctx.fill(); ctx.globalAlpha = 1; ctx.strokeStyle = pal.accent; ctx.lineWidth = 1.6; ctx.stroke(); }
      else { ctx.strokeStyle = pal.halo; ctx.lineWidth = 8; ctx.stroke(); ctx.strokeStyle = pal.accent; ctx.lineWidth = 4.6; ctx.stroke(); }
    });
    if (ui.box) {
      var b = ui.box; ctx.setLineDash([6, 5]); ctx.strokeStyle = pal.accent; ctx.lineWidth = 1.6; ctx.globalAlpha = 0.12; ctx.fillStyle = pal.accent;
      ctx.fillRect(Math.min(b[0], b[2]), Math.min(b[1], b[3]), Math.abs(b[2] - b[0]), Math.abs(b[3] - b[1])); ctx.globalAlpha = 1;
      ctx.strokeRect(Math.min(b[0], b[2]), Math.min(b[1], b[3]), Math.abs(b[2] - b[0]), Math.abs(b[3] - b[1])); ctx.setLineDash([]);
    }
  }
  /* The springs that hold a floater, with the symbols of the other screens (FEMSym): a water spring as a spring on two waves under its
     point half way up the pontoons, a mooring spring as a spring from the wall of its column outward to a hatched mark of the sea bed.
     They sit inside the walls, so their symbols are drawn on top. */
  function drawSprings(B) {
    if (!window.FEMSym) return;
    var P = EX.model.points || [], X = EX.model.X;
    P.forEach(function (p) {
      if (!p || !p.sign) return;
      var n = p.n, off = p.at ? [p.at[0] - X[3 * n], p.at[1] - X[3 * n + 1], p.at[2] - X[3 * n + 2]] : [0, 0, 0], o = onScreen(B, off), x = sx(n) + cam.s * o[0], y = sy(n) + cam.s * o[1];
      var d = onScreen(B, p.sign === 'moor' ? p.out || [1, 0, 0] : [0, 0, -1]), L = Math.hypot(d[0], d[1]), at = p.at || [X[3 * n], X[3 * n + 1], X[3 * n + 2]];
      ctx.globalAlpha = CL && S.clip.sgn * (at[S.clip.axis] - clipPos()) > 0.01 ? 0.3 : 1;   // faint where the section has taken its column away
      FEMSym.draw(ctx, p.sign === 'moor' ? 'spring' : 'water', x, y, { dir: L > 0.25 ? [d[0] / L, d[1] / L] : p.sign === 'moor' ? [1, 0] : [0, 1], col: pal.sup, halo: pal.halo, bg: pal.halo });
    });
    ctx.globalAlpha = 1;
  }
  /* ---------- the pin on the highest stress ----------
     Its place in the picture as it is drawn now, and whether it can be seen there. */
  function pinSpot() {
    var p = ui.pin, i = p.i; if (p.k === 'n') return { x: sx(i), y: sy(i), seen: vis(i) };
    var mv = XS === X1, x = mv ? SX1[i] : SX0[i], y = mv ? SY1[i] : SY0[i], z = mv ? SZ1[i] : SZ0[i], a = x | 0, b = y | 0, seen = a >= 0 && b >= 0 && a < bw && b < bh && !(p.cut && CL && SC && SC[i] > 0) && z >= zb[b * bw + a] - 2 * zeps;
    return { x: x / rs, y: y / rs, seen: seen };
  }
  function pinKey() { return ui.pin ? S.field + ui.pin.k + ui.pin.i : ''; }
  function drawPin() {
    var q = pinSpot(), x = q.x, y = q.y, r = FEMHot.PINR, h = FEMHot.PINH, what = ui.result.kind === 'diff' ? 'largest error' : fieldOf(S.field).signed ? 'largest' : 'highest', b;
    placed.push([cw - 200 - insR, ch - 72, cw, ch]);   // the colour scale keeps its corner
    if (x > -20 && x < cw + 20 && y > -5 && y < ch + 30) { FEMHot.pin(ctx, x, y, q.seen, pal.strong, pal.halo); placed.push([x - r, y - h - r, x + r, y]); }
    tag(fmtR(ui.pin.v, 's'), FEMHot.words(ui.look && ui.look.key === pinKey(), q.seen, what), x, y - h - 30, pal.strong);
    b = placed[placed.length - 1]; ui.pinBox = FEMHot.boxes(b, x, y);
  }
  /* A tap on the pin turns the view to it: from a side that sees it, near how the model stands now, and close by. Where it lies inside, the section plane opens the model there.
     Another tap goes back to the view, and to the section, from before. */
  function goPin() {
    var L = ui.look, p = ui.pin, q = pinSpot(), v = p.k === 's' ? SW0 : W0, m = p.k === 's' ? SW1 : W1, at = [v[3 * p.i], v[3 * p.i + 1], v[3 * p.i + 2]], to = [m[3 * p.i], m[3 * p.i + 1], m[3 * p.i + 2]], key = pinKey(), way = null, B = basis();
    if (L && L.key === key) { goHome(to); sync(); return; }
    var home = L || { cam: { az: cam.az, el: cam.el, s: cam.s, ox: cam.ox, oy: cam.oy, auto: cam.auto }, clip: Object.assign({}, S.clip) };
    if (!(q.seen && CL)) {
      var tri = function (Q, n) { var T = new Int32Array(6 * n), i, o, j = 0; for (i = 0; i < n; i++) { o = 4 * i; T[j++] = Q[o]; T[j++] = Q[o + 1]; T[j++] = Q[o + 2]; T[j++] = Q[o]; T[j++] = Q[o + 2]; T[j++] = Q[o + 3]; } return T; }, sets = [{ P: W0, T: tri(FN, nF), cut: true }];
      if (SK) { var ct = new Uint8Array(2 * SK.ql.length); for (var i = 0; i < SK.ql.length; i++) ct[2 * i] = ct[2 * i + 1] = cutPart(i) ? 1 : 0; sets.push({ P: SW0, T: tri(SK.quad, SK.ql.length), cut: ct }); }
      way = FEMHot.look({ p: at, n: pinNormal(p), one: !SHELL && p.k === 'n', d: B.d, size: size, near: Math.max(0.004 * size, Math.min(0.02 * size, p.h)), box: BX, sets: sets });
    }
    var s = clamp(Math.min(cw, ch) / clamp(14 * p.h, 0.1 * size, 0.35 * size), cam.s, Math.min(cw, ch) / size * 60), c = way ? way.clip : null;
    home.key = key; ui.look = home;
    if (way && (c || CL)) setSection(c ? { on: true, axis: c.axis, f: (c.at - BX[c.axis][0]) / (BX[c.axis][1] - BX[c.axis][0]), sgn: c.sgn } : Object.assign({}, S.clip, { on: false }));
    fly({ az: way ? way.az : cam.az, el: way ? way.el : cam.el, s: s, x: cw / 2, y: ch / 2, auto: false }, to);
    if (c) toast(FEMHot.INSIDE, '', 6000); else if (!way && !q.seen) toast(FEMHot.NOWAY, '', 5000);
    sync();
  }
  function goHome(to) { var L = ui.look; ui.look = null; setSection(L.clip); fly(L.cam, to); }
  /* Peak: the pin with its value and its tap are there only while this is on. Switched on it marks the highest place nearest the eye; switched off on the way it goes back to the view from before. */
  function setPeak(on) {
    ui.peak = on;
    if (on) { ui.pinAt = null; if (ui.pin) ui.pin = choosePin(hotOf(fieldOf(S.field), ui.result)); }
    else if (ui.look) { var p = ui.pin, m = p && p.k === 's' ? SW1 : W1; hideToast(); goHome(p ? [m[3 * p.i], m[3 * p.i + 1], m[3 * p.i + 2]] : [0, 0, 0]); }
    sync(); draw();
  }
  /* the way the surface looks at the pin: the mean over the faces round a node of a solid; for a wall or a bar the first face there, either way */
  function pinNormal(p) {
    var Q = p.k === 's' ? SK.quad : FN, P = p.k === 's' ? SW0 : W0, n = p.k === 's' ? SK.ql.length : nF, N = [0, 0, 0], i, k, a, b, c, e, l;
    for (i = 0; i < n; i++) for (k = 0; k < 4; k++) if (Q[4 * i + k] === p.i) {
      a = 3 * Q[4 * i]; b = 3 * Q[4 * i + 1]; c = 3 * Q[4 * i + 2]; e = 3 * Q[4 * i + 3];
      var ux = P[c] - P[a], uy = P[c + 1] - P[a + 1], uz = P[c + 2] - P[a + 2], vx = P[e] - P[b], vy = P[e + 1] - P[b + 1], vz = P[e + 2] - P[b + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
      if (!SHELL && p.k === 'n' || x * N[0] + y * N[1] + z * N[2] >= 0) { N[0] += x; N[1] += y; N[2] += z; }
    }
    l = Math.hypot(N[0], N[1], N[2]); return l > 0 ? [N[0] / l, N[1] / l, N[2] / l] : null;
  }
  function setSection(c) { S.clip = Object.assign({}, c); setClip(); save(); resizeSoon(); }
  /* the view and the section from before the way to the pin come back, at once; with another example or another shape of this one the pin goes too */
  function lookBack() { if (ui.look) { S.clip = Object.assign({}, ui.look.clip); Object.assign(cam, ui.look.cam); } ui.look = FLY = null; }
  function lookOff() { lookBack(); ui.pin = ui.pinAt = ui.pinBox = null; }
  /* the view on its way to another one */
  var FLY = null;
  function fly(v, to) {
    FLY = { step: FEMHot.flight(cam, v, to, clock()), auto: !!v.auto }; cam.auto = false;
    if (calm) { flyStep(Infinity); draw(); } else moving();
  }
  function flyStep(now) {
    if (FLY.step(now)) return true;
    cam.auto = FLY.auto; FLY = null; if (soft) { soft = false; sizes(); } saveSoon(); return false;
  }
  function overlays(B, def) {
    var i, heat = ui.mode === 'heat', pick = heat || ((ui.mode === 'support' || ui.mode === 'load') && ui.pk === 'part');
    hits = []; placed = [];
    if (!def && MARK && MARK.hidden.length) {   // badly shaped cells inside the body
      ctx.strokeStyle = 'rgb(' + pal.low.join() + ')'; ctx.lineWidth = 1.6; ctx.setLineDash([]);
      MARK.hidden.forEach(function (p) { if (CL && S.clip.sgn * (p[S.clip.axis] - clipPos()) > 0) return; var q = scr(B, p); ctx.beginPath(); ctx.arc(q[0], q[1], 4, 0, 2 * PI); ctx.stroke(); });
    }
    if (!def) {
      /* held edges, then the edges offered for a tap, then the picked one */
      ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.setLineDash([]);
      EX.regions.forEach(function (r) {
        if (r.type !== 'edge') return;
        var hb = heat ? heatOn(r.name) : null, held = heat ? !!hb : !!CFG.sup[r.name], offered = offer(r), sel = pick && ui.sel === r.name;
        if (!held && !offered && !sel) return;
        if (!edgePath(r)) return;
        ctx.strokeStyle = pal.halo; ctx.lineWidth = sel ? 8 : 6.5; ctx.stroke();
        if (sel) { ctx.strokeStyle = pal.accent; ctx.lineWidth = 5; ctx.stroke(); }
        else if (held) { ctx.strokeStyle = hb && hb.k !== 'h' ? pal.load : pal.sup; ctx.lineWidth = 3.6; ctx.stroke(); }
        else { ctx.strokeStyle = pal.accent; ctx.lineWidth = 2.4; ctx.setLineDash([5, 6]); ctx.stroke(); ctx.setLineDash([]); }
      });
      if (!heat) { drawRegionSyms(B); drawLoads(B); }
      if (ui.mode === 'erase') drawRm(B);
      if (ui.mode === 'erase') EX.regions.forEach(function (r) {   // what can be erased is named, with what it carries
        if (!carries(r)) return;
        var p = spot(r); if (!p) return;
        var held = !!CFG.sup[r.name], ld = loaded(r);
        tag(r.name + (p.behind ? ' (behind)' : ''), ld && held ? 'load and support' : ld ? 'load' : supText(r), p.x, p.y + (r.type === 'edge' ? 16 : 0), held && !ld ? pal.sup : pal.strong, r);
      });
      if (pick) EX.regions.forEach(function (r) {
        if (!(heat || (ui.mode === 'support' ? r.sup.length : r.loads.length))) return;
        var p = spot(r); if (!p) return;
        var sel = ui.sel === r.name, l = loadOn(r.name), hb = heat ? heatOn(r.name) : null, second = heat ? heatText(r.name) : ui.mode === 'support' ? supText(r) : (l && l.v ? '' : 'no load');
        tag(r.name + (p.behind ? ' (behind)' : ''), second, p.x, p.y + (r.type === 'edge' ? 16 : 0), sel ? pal.accent : hb ? (hb.k === 'h' ? pal.sup : pal.load) : ui.mode === 'support' && CFG.sup[r.name] ? pal.sup : pal.strong, r);
      });
    }
    if (ui.mode !== 'heat') drawSprings(B);
    if (EX.patch && ui.mode !== 'heat' && ui.mode !== 'modes') {   // the part of the plate that the pressure is on
      var Q = EX.patch; ctx.strokeStyle = pal.load; ctx.lineWidth = 1.8; ctx.setLineDash([6, 4]); ctx.beginPath();
      [[Q[0], Q[1]], [Q[2], Q[1]], [Q[2], Q[3]], [Q[0], Q[3]]].forEach(function (q, k) { var e = scr(B, [q[0], q[1], 0]); if (k) ctx.lineTo(e[0], e[1]); else ctx.moveTo(e[0], e[1]); });
      ctx.closePath(); ctx.stroke(); ctx.setLineDash([]);
    }
    if (def && ui.mode === 'result' && ui.result && ui.result.who) label(ui.result.who, cw / 2, CL ? 32 : 14, pal.text, 'center', true);
    ui.pinBox = null; if (def && ui.mode === 'result' && ui.peak && ui.pin && ui.result) drawPin();
    /* a value read off with a tap */
    if (def && ui.mode === 'result' && ui.probe >= 0 && ui.result) {
      var p = ui.probe, x = sx(p), y = sy(p), U = ui.result.U;
      ctx.fillStyle = pal.halo; ctx.beginPath(); ctx.arc(x, y, 6.5, 0, 2 * PI); ctx.fill(); ctx.fillStyle = pal.strong; ctx.beginPath(); ctx.arc(x, y, 4, 0, 2 * PI); ctx.fill();
      var pf = fieldOf(S.field), pc = pf.signed && !ui.result.heat ? curField() : null;
      if (ui.result.heat) tag(FEMRange.num(ui.result.T[p]) + ' \u00b0C', ui.result.timeTag || 'Temperature', x, y - 30, pal.strong);
      else tag(fmtR(Math.hypot(U[p * ND], U[p * ND + 1], U[p * ND + 2]), 'u'), (ui.result.light ? ui.result.timeTag : pc && !(LN && LN[p] === 2) ? pf.name + ' ' + fmtR(pc.node[p], 's') : 'von Mises ' + fmtR(ui.nodeVm[p], 's')), x, y - 30, pal.strong);
    }
    /* the section plane: its outline round the model, and where it sits */
    if (CL) {
      var ca = S.clip.axis, c1 = (ca + 1) % 3, c2 = (ca + 2) % 3, pd = 0.04 * size;
      ctx.strokeStyle = pal.accent; ctx.lineWidth = 1.4; ctx.setLineDash([6, 5]); ctx.globalAlpha = 0.7; ctx.beginPath();
      [[BX[c1][0] - pd, BX[c2][0] - pd], [BX[c1][1] + pd, BX[c2][0] - pd], [BX[c1][1] + pd, BX[c2][1] + pd], [BX[c1][0] - pd, BX[c2][1] + pd]].forEach(function (q, k) {
        var pp = [0, 0, 0]; pp[ca] = clipPos(); pp[c1] = q[0]; pp[c2] = q[1];
        var x = cam.ox + cam.s * (pp[0] * B.r[0] + pp[1] * B.r[1]), y = cam.oy - cam.s * (pp[0] * B.u[0] + pp[1] * B.u[1] + pp[2] * B.u[2]);
        if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      });
      ctx.closePath(); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
      label(clipText(), cw / 2, 14, pal.accent);
    }
    /* axes in the corner */
    var cx = 30 + insL, cy = ch - 30, cols = ['#dc2626', '#16a34a', '#2563eb'];
    for (i = 0; i < 3; i++) { var e = [0, 0, 0]; e[i] = 1; var a = onScreen(B, e); ctx.strokeStyle = cols[i]; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + a[0] * 20, cy + a[1] * 20); ctx.stroke(); label(AX[i], cx + a[0] * 28, cy + a[1] * 28, cols[i]); }
    /* colour scale */
    if (def) {
      var modes = ui.mode === 'modes', w = !modes && ui.sc && ui.sc.f && ui.sc.f.signed && (ui.sc.cut || ui.sc.own) ? 180 : 150, x0 = cw - w - 12 - insR, y0 = ch - 22, gr = ctx.createLinearGradient(x0, 0, x0 + w, 0);   // longer where a mark at both ends leaves the 0 less room
      for (i = 0; i <= 4; i++) gr.addColorStop(i / 4, rampCss(i / 4));
      ctx.fillStyle = gr; ctx.fillRect(x0, y0, w, 8);
      var lf = modes ? null : fieldOf(S.field);
      if (lf && ui.sc) {   // a mark at an end says that some values lie beyond it and take its colour
        var sc = ui.sc, E = FEMRange.ends(sc), hand = sc.own ? ', range set by hand' : '', ht = !!(ui.result && ui.result.heat);
        if (ht) lf = { id: 'T' };
        var hiT = E.hi + (lf.signed ? '' : ' ' + sc.u), num = function (v) { return FEMRange.num(v * sc.k); };
        label(E.lo, x0, y0 - 9, pal.text, 'left'); label(hiT, x0 + w, y0 - 9, pal.text, 'right');
        if (E.zero >= 0 && FEMRange.zeroFits(ctx, E.lo, hiT, x0, w, x0 + w * E.zero)) label('0', x0 + w * E.zero, y0 - 9, pal.text, 'center');
        label(ht ? 'Temperature' + (ui.result.timeTag ? ', ' + ui.result.timeTag : '') : lf.signed ? lf.name + (SHELL ? ', ' + faceName() : '') + ', ' + sc.u + ', plus in tension' + hand : (S.field === 'u' ? 'Movement' : 'Stress (von Mises)') + hand, x0 + w, y0 - 25, pal.text, 'right', true);
        if (sc.cut && ui.peak) label(lf.signed ? 'Lowest ' + num(sc.d[0]) + ', highest ' + num(sc.d[1]) : 'Highest ' + num(sc.d[1]) + ' ' + sc.u, x0 + w, y0 - 41, pal.text, 'right');   // the Auto range ends below the largest: what that is
      } else {
        label('0', x0, y0 - 9, pal.text, 'left');
        label(fPk(ui.modes.list[ui.modeIx].peak) + ' /\u221akg', x0 + w, y0 - 9, pal.text, 'right');
        label('Peak at unit modal mass', x0 + w, y0 - 25, pal.text, 'right', true);
      }
    }
  }

  /* ---------- solving and results ---------- */
  function nice(v) { for (var i = STEPS.length - 1; i >= 0; i--) if (STEPS[i] <= v) return STEPS[i]; return STEPS[0]; }
  function setField(rescale) {
    var r = ui.result; if (!r) return;
    if (r.heat) {   // temperatures: nothing moves, the colours run from the lowest to the highest (of the whole run, for a state of a run in time)
      var hd = r.span || [r.lo, r.hi], hR = hd[1] - hd[0] > 1e-9 * Math.max(1, Math.abs(hd[0]), Math.abs(hd[1])) ? [hd[0], hd[1]] : [hd[0] - 0.5, hd[1] + 0.5], hT = r.T, j;
      if (!D || D.length !== 3 * nn || !D.still) { D = new Float32Array(3 * nn); D.still = true; }
      ui.sc = { kd: 'T', u: '\u00b0C', k: 1, d: [r.lo, r.hi], R: hR, own: false }; ui.maxShown = hR[1];
      for (j = 0; j < 4 * nF; j++) FT[j] = FEMRange.t(hT[FN[j]], hR);
      for (j = 0; j < nn; j++) NT[j] = FEMRange.t(hT[j], hR);
      if (SK) { ST.fill(NaN); SD.fill(0); }
      TM = 1; ui.pin = null; return false;
    }
    var U = r.U, i, k, mx = r.maxU, f = fieldOf(S.field), why = f.signed ? r.field.zero(f.id) : '';
    if (why) { S.field = 'vm'; f = fieldOf('vm'); toast(why + ' The colours show von Mises instead.', 'warn', 7000); }   // kept from another example, but this one cannot have it
    D = new Float32Array(3 * nn);
    for (i = 0; i < nn; i++) { D[3 * i] = U[i * ND]; D[3 * i + 1] = U[i * ND + 1]; D[3 * i + 2] = U[i * ND + 2]; }
    if (!ui.nodeVm || ui.nodeVm.length !== nn) ui.nodeVm = new Float32Array(nn); else ui.nodeVm.fill(0);
    for (i = 0; i < 4 * nF; i++) { var v = r.vm[FV[i]]; if (v > ui.nodeVm[FN[i]]) ui.nodeVm[FN[i]] = v; }
    if (SK) { var sv = skinVm(r).v; for (i = 0; i < SK.nv; i++) if (sv[i] > ui.nodeVm[SK.node[i]]) ui.nodeVm[SK.node[i]] = sv[i]; }   // a node of a beam reads the stress of its wall
    var sc = ui.sc = scaleOf(f), R = sc.R;   // a signed stress has 0 in the middle of its full range; values beyond the range take the end colours
    ui.maxShown = R[1]; ui.pin = f.id === 'u' || r.light ? null : choosePin(hotOf(f, r));
    if (SK) SD = FEMS.skinMotion(EX.model, SK, U);
    if (f.id === 'u') { for (i = 0; i < 4 * nF; i++) { k = FN[i]; FT[i] = FEMRange.t(Math.hypot(D[3 * k], D[3 * k + 1], D[3 * k + 2]), R); } for (i = 0; i < nn; i++) NT[i] = FEMRange.t(Math.hypot(D[3 * i], D[3 * i + 1], D[3 * i + 2]), R); TM = 1;
      if (SK) for (i = 0; i < SK.nv; i++) ST[i] = FEMRange.t(Math.hypot(SD[3 * i], SD[3 * i + 1], SD[3 * i + 2]), R); }
    else {
      ui.cv = f.id === 'vm' ? r.vm : curField().v; ui.cmap = function (x) { return FEMRange.t(x, R); };
      for (i = 0; i < 4 * nF; i++) FT[i] = ui.cmap(ui.cv[FV[i]]); TM = 2;
      if (SK) { var sv = skinValues(f, r); if (sv) for (i = 0; i < SK.nv; i++) ST[i] = sv[i] === sv[i] ? FEMRange.t(sv[i], R) : NaN; else ST.fill(NaN); }
      if (SK && BN && r.solid6) for (i = 0; i < nn; i++) if (BN[i]) NT[i] = FEMRange.t(FEMS.stressOf6(r.solid6.subarray(6 * i, 6 * i + 6), f.id), R);   // for the cut faces of the solid cells
    }
    if (rescale) ui.scale = mx > 0 ? nice(0.07 * size / mx) : 1;
    return !!why;
  }
  function replay() { ui.anim = 0; animT0 = clock(); draw(); }
  /* ---------- states from a run in time (uitime.js) ----------
     While a run is followed, its states take the place of the result: light ones (movement only) as it goes and for the slider,
     a full one (with every stress) for the peak. The resting result is kept and comes back when the run is left. */
  var tBase = null, tField = '';
  function timeOff() { if (window.FEMTime) window.FEMTime.left('3s'); if (window.FEMHeatUI) window.FEMHeatUI.left(); }
  /* a run in time starts from a resting answer of the loads alone: not from temperatures, and not from an answer with a temperature load in it */
  function timeBase() { return tBase || (ui.result && !ui.result.timeNote && !ui.result.heat && !ui.result.th && !ui.result.ml ? ui.result : null); }
  /* temperatures on show (uiheat.js): a state of a run in time, or the temperatures at rest it started from. quiet: the rows stay as they are.
     uiml.js shows the prediction of the trained model the same way. rescale: with a new scale for the deformed shape. */
  function heatShow(r, quiet, rescale) { ui.result = r; ui.mode = 'result'; if (ui.probe >= nn) ui.probe = -1; setField(!!rescale); ui.anim = 1; if (!quiet) { sync(); resizeSoon(); } draw(); }
  /* the run in time of the temperatures is over: what was there before it comes back, or else the heat set-up */
  function heatEnd(base) {
    if (!ui.result || !ui.result.heat || !ui.result.timeNote) return;
    ui.result = base || null;
    if (!ui.result) { D = null; ui.probe = -1; if (ui.mode === 'result') ui.mode = 'heat'; } else if (ui.mode === 'result') setField(false);
    sync(); resizeSoon(); draw();
  }
  function timeShow(U, o) {
    if (!tBase) { if (!ui.result) return false; tBase = ui.result; tField = S.field; }
    var r, i, k;
    if (o.full) { r = FEMSX.state(EX, CFG, tBase, U); S.field = tField; }
    else {
      r = {}; for (k in tBase) r[k] = tBase[k];
      var mx = 0, at = -1;
      for (i = 0; i < nn; i++) { var m = Math.hypot(U[i * ND], U[i * ND + 1], U[i * ND + 2]); if (m > mx) { mx = m; at = i; } }
      r.U = U; r.maxU = mx; r.maxUAt = at; r.light = true; r.checks = []; S.field = 'u';
    }
    r.span = o.top > 0 ? [0, o.top] : null; r.timeNote = o.note; r.timeTag = o.tag || '';
    ui.result = r; ui.mode = 'result';
    if (o.rescale && o.top > 0) ui.scale = nice(0.07 * size / o.top);
    setField(false); ui.anim = 1; if (!o.quiet) sync(); draw();
    return true;
  }
  function timeEnd() {
    if (!tBase) return;
    S.field = tField; if (ui.result && ui.result.timeNote) ui.result = tBase;
    tBase = null;
    if (ui.mode === 'result' && ui.result) { setField(true); sync(); draw(); }
  }
  function warnings() {
    var r = ui.result, w = [];
    if (!r || r.heat) return w;
    if (r.maxU > 0.05 * size) w.push('The movement is large for the size of the structure, so this small-movement calculation is no longer accurate.');
    else if (EX.flat && r.maxU > CFG.mats[0].t) w.push('The plate sags more than its own thickness. A real plate then also carries the load by stretching, so its true movement and bending stress are smaller than shown.');
    var E = r.maxVmE || CFG.mats[0].E;   // of the part that carries it
    if (r.maxVm > YIELD && E > 150e9 && E < 260e9) w.push('The largest stress is above 355 MPa, the yield stress of common structural steel. Steel would have yielded there, and this elastic result is not valid beyond that point.');
    return w;
  }
  function blurVal() { var a = document.activeElement; if (a && (a.id === 'loadSVal' || a.id === 'pickSVal' || a.id === 'windV' || /^(vs|pv)[012]$/.test(a.id))) a.blur(); }
  /* o: { heat: 1 } works out the temperatures at rest in place of the stresses; { T } solves the stresses with these temperatures as the load */
  function solveNow(o) {
    timeOff();
    var r;
    try { r = FEMMeter.run(o && o.heat ? 'heat' : 'solve', function () { return o && o.heat ? FEMSX.heatRun(EX, CFG) : FEMSX.run(EX, CFG, o); }); }
    catch (err) { if (window.console) console.error(err); toast('The calculation stopped on an unexpected error. Nothing was changed.', 'warn', 6000); return false; }
    return solved(r);
  }
  function solved(r) {
    if (!r.ok) {
      var water = r.error === 'noload' && CFG.loads.some(function (l) { return l.k === 'h' && l.v; });
      toast(water ? 'The water level is at or below the lowest point of that surface, so the water presses on nothing. Raise the level.' : r.msg, 'warn', 6000); return false;
    }
    timeOff(); ui.result = r; ui.probe = -1;
    var fell = setField(true); ui.mode = 'result'; sync(); resizeSoon(); replay();
    var w = warnings(); if (w.length) toast(w[0] + ' See Details.', 'warn', 7000);
    else if (r.th && !fell) toast(r.th.given ? 'The stresses of that instant: its temperatures are the load, with the loads you set.' : r.th.even ? 'The whole structure at ' + FEMRange.num(r.th.lo) + ' \u00b0C is part of the load (free of stress at ' + FEMRange.num(r.th.t0) + ' \u00b0C).' : 'The temperatures, ' + FEMRange.num(r.th.lo) + ' to ' + FEMRange.num(r.th.hi) + ' \u00b0C, are part of the load. Heat turns that off.', '', 6000);
    else if (!fell) hideToast();
    return true;
  }
  /* The second thread (bg.js), where this browser has one. The screen then stays alive during the work, which can be stopped. */
  function bgOn() { return typeof FEMBG !== 'undefined' && !!FEMBG && FEMBG.can(); }
  /* the message of a job on the second thread: what it is doing, how long it has been at it, and a Stop button */
  function watch(head) {
    var t0 = clock(), note = '';
    function show() { if (undoCfg) return; var s = Math.round((clock() - t0) / 1000); working(head + (note ? ' ' + note : '') + (s >= 3 ? ' (' + s + ' s)' : '')); }   // an Undo on show is left alone
    clearInterval(workTick); workTick = setInterval(show, 1000); show();
    return function (p) {
      if (p.round !== undefined) note = 'round ' + p.round;
      else if (p.stage === 1) note = 'setting up';
      else if (p.stage === 2) note = p.value > 0 ? Math.min(99, Math.floor(100 * p.value)) + ' %' : 'working';
      else if (p.stage === 3) note = 'step ' + grp(Math.round(p.value));
      show();
    };
  }
  function solve(o) {
    o = o && (o.heat || o.T) ? o : undefined;   // a tap hands in its event
    blurVal(); if (busy && busyKind === 'solve') return;
    cancelJob();   // Solve pressed while the vibration modes are being worked out: the modes give way
    busy = true; busyKind = 'solve'; var my = ++jobNo, head = o && o.heat ? 'Working out the temperatures at ' + grp(nn) + ' nodes...' : 'Solving ' + grp(unknowns()) + ' unknowns...';
    function here() { toast(head, '', 20000); setTimeout(function () { if (my !== jobNo) return; busy = false; busyKind = ''; solveNow(o); }, 30); }   // on the screen's own thread
    if (!bgOn()) { here(); return; }
    function done(err, r) {
      if (my !== jobNo) return;
      endBg();
      if (err && err.nostart) { here(); return; }
      if (err && err.stopped) { busy = false; busyKind = ''; hideToast(); return; }
      busy = false; busyKind = '';
      if (err) { if (window.console) console.error(err.thrown || err.error); toast('The calculation stopped on an unexpected error. Nothing was changed.', 'warn', 6000); return; }
      solved(r);
    }
    function step(p) { if (my === jobNo && prog) prog(p); }
    var prog = null, job = o && o.heat ? FEMSX.heatBg(EX, CFG, FEMBG, done, step) : FEMSX.runBg(EX, CFG, FEMBG, done, step, o);
    if (!job) { here(); return; }
    bgJob = job; prog = watch(head);
  }
  function resizeSoon() { if (window.requestAnimationFrame) window.requestAnimationFrame(resize); else resize(); }
  function setMode(m) {
    if (SPOT) { SPOT = null; hideToast(); }
    if (m !== 'result') timeOff();
    if ((m === 'result' && !ui.result) || (m === 'modes' && !ui.modes)) m = 'view';
    if (m === 'modes') { ui.result = null; setModeShape(); } else if (m === 'result') setField(false);
    if ((m === 'support' || m === 'load') && curSel().length) ui.pk = 'sel';
    if (m !== ui.mode) { rmCancel(); ui.box = null; }
    ui.mode = m; if (m !== 'support' && m !== 'load' && m !== 'heat') ui.sel = null; else if (ui.sel) { var r = region(ui.sel); if (!r || (m !== 'heat' && !(m === 'support' ? r.sup.length : r.loads.length))) ui.sel = null; }
    sync(); draw(); resizeSoon();
  }
  function modesDone(r, from) {
    var all = r.modes.filter(function (q) { return !q.rigid; }), keep = ui.modes;   // with modes of this model in hand already, the one on show stays on show
    if (!all.length) { toast('No vibration mode was found.', 'warn'); return false; }
    ui.modes = { all: all, want: asked, list: all.slice(0, asked), mass: r.mass, nRigid: r.modes.length - all.length, worked: r.modes.length, refs: r.refs, converged: r.converged, n: r.n };
    if (keep) ui.modeIx = Math.min(ui.modeIx, ui.modes.list.length - 1); else { ui.modeIx = 0; ui.amp = 1; ui.play = true; }
    /* show them at once, unless the user has gone on to something else in the meantime */
    if (ui.on && (from === undefined || (ui.mode === from && $('backdrop').hidden))) { hideToast(); setMode('modes'); }
    else if (ui.on) { if (ui.mode === 'modes') { setModeShape(); sync(); draw(); if (!$('detailsS').hidden) modeDetails(); } else if (!undoCfg) toast('The vibration modes are ready. Press Modes to see them.', '', 6000); }
    return true;
  }
  /* how many modes to ask the core for: the number that is set, and the ways the model can still move without bending, which come first at 0 Hz */
  var asked = 0;
  function askFor(want) { asked = want || S.nm; return asked + FEMS.freeMotions(EX.model, FEMSX.conditions(EX, CFG, true).fix); }
  function modesNow(want) {
    var r;
    try { r = FEMMeter.run('modes', function () { return FEMSX.runModes(EX, CFG, askFor(want), true); }); } catch (err) { if (window.console) console.error(err); toast('The calculation stopped on an unexpected error.', 'warn', 6000); return false; }
    if (!r.ok) { toast(r.msg, 'warn', 6000); return false; }
    return modesDone(r);
  }
  /* the same in short steps, so the screen stays alive and says how far it is */
  function runModes(want) {
    blurVal(); if (busy) return;
    timeOff();
    if (want) S.nm = FEMCount.clean(want, 's');
    busy = true; busyKind = 'modes'; var my = ++jobNo, job = null, from = ui.mode, head = 'Working out the vibration modes...';
    function fail(msg) { busy = false; busyKind = ''; FEMMeter.stop('failed'); toast(msg, 'warn', 6000); }
    function here() { toast(head, '', 120000); setTimeout(step, 30); }   // on the screen's own thread, in short steps
    function step() {
      if (my !== jobNo) return;
      var done;
      try {
        if (!job) { FEMMeter.start('modes'); job = FEMSX.modesSteps(EX, CFG, askFor()); if (!job.ok) { fail(job.msg); return; } }
        done = job.round(); FEMMeter.step();
        if (done === 'illcond') { fail(FEMS.MSG.illcond); return; }
        if (!done) { if (!undoCfg) toast('Working out the vibration modes... round ' + job.st.it, '', 120000); setTimeout(step, 0); return; }   // an Undo on show is left alone
        var r = job.end(); busy = false; busyKind = ''; FEMMeter.stop('done'); modesDone(r, from);
      } catch (err) { if (window.console) console.error(err); fail('The calculation stopped on an unexpected error.'); }
    }
    if (!bgOn()) { here(); return; }
    var prog = null, bj = FEMSX.modesBg(EX, CFG, askFor(), FEMBG, function (err, r) {
      if (my !== jobNo) return;
      endBg();
      if (err && err.nostart) { here(); return; }
      if (err && err.stopped) { busy = false; busyKind = ''; hideToast(); return; }
      if (err) { if (window.console) console.error(err.thrown || err.error); fail('The calculation stopped on an unexpected error.'); return; }
      if (!r.ok) { fail(r.msg); return; }
      busy = false; busyKind = ''; modesDone(r, from);
    }, function (p) { if (my === jobNo && prog) prog(p); });
    if (!bj) { here(); return; }
    bgJob = bj; prog = watch(head);
  }
  /* The Modes button: the modes in hand, or a new run when there are none or fewer than the number that is set. */
  function showModes() {
    if (busy) return;
    if (!FEMCount.enough(ui.modes, S.nm)) { runModes(); return; }
    ui.modes.list = ui.modes.all.slice(0, S.nm); ui.modeIx = Math.min(ui.modeIx, ui.modes.list.length - 1); setMode('modes');
  }
  /* Another number of modes. A run under way was for the old number, so it gives way to one for the new. */
  function setCount(n) {
    var run = busy && busyKind === 'modes';
    S.nm = n; save(); if (run) cancelJob(); sync();
    if (run || ui.mode === 'modes') showModes();
  }
  function setModeShape() {
    var md = ui.modes.list[ui.modeIx], sh = md.shape, i, k;
    D = new Float32Array(3 * nn);
    for (i = 0; i < nn; i++) { D[3 * i] = sh[i * ND]; D[3 * i + 1] = sh[i * ND + 1]; D[3 * i + 2] = sh[i * ND + 2]; }
    for (i = 0; i < 4 * nF; i++) { k = FN[i]; FT[i] = Math.hypot(D[3 * k], D[3 * k + 1], D[3 * k + 2]); }
    for (i = 0; i < nn; i++) NT[i] = Math.hypot(D[3 * i], D[3 * i + 1], D[3 * i + 2]); TM = 1;
    if (SK) { SD = FEMS.skinMotion(EX.model, SK, sh); for (i = 0; i < SK.nv; i++) ST[i] = Math.hypot(SD[3 * i], SD[3 * i + 1], SD[3 * i + 2]); }
    animT0 = clock() - 425;   // starts at the full swing, so a paused mode shows its shape
  }

  /* ---------- touch ---------- */
  function pos(e) { var r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  function nPtr() { return Object.keys(ptrs).length; }
  function two() { var k = Object.keys(ptrs), a = ptrs[k[0]], b = ptrs[k[1]]; return { cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2, d: Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1])) }; }
  function anchor2() { var t = two(); ui.box = null; gest = { kind: 'two', cx: t.cx, cy: t.cy, d: t.d, moved: true }; }
  function onDown(e) {
    if (e.pointerType === 'mouse' && e.button > 2) return;
    blurVal(); disarmS(); FLY = null;
    if (e.isPrimary && nPtr()) { ptrs = {}; gest = null; still(); }   // a finger whose end never arrived must not turn the next touch into a pinch
    try { cv.setPointerCapture(e.pointerId); } catch (x) { /* older browsers */ }
    var p = pos(e); ptrs[e.pointerId] = p;
    if (nPtr() === 1) gest = { kind: (e.button === 2 || e.shiftKey) ? 'pan' : (ui.mode === 'select' && ui.sw === 'box') || (ui.mode === 'erase' && ui.rm.way === 'box') ? 'box' : 'turn', btn: e.button || 0, x: p[0], y: p[1], x0: p[0], y0: p[1], t: Date.now(), moved: false };
    else anchor2();
    if (e.cancelable) e.preventDefault();
  }
  function onMove(e) {
    if (!(e.pointerId in ptrs) || !gest) return;
    var p = pos(e); ptrs[e.pointerId] = p;
    if (gest.kind === 'wait') return;
    if (gest.kind === 'two') {
      if (nPtr() < 2) return;
      var t = two(); cam.ox += t.cx - gest.cx; cam.oy += t.cy - gest.cy; zoomAt(t.cx, t.cy, t.d / gest.d); gest.cx = t.cx; gest.cy = t.cy; gest.d = t.d; moving(); return;
    }
    if (gest.kind === 'box') { if (!gest.moved && Math.hypot(p[0] - gest.x0, p[1] - gest.y0) < 8) return; gest.moved = true; ui.box = [gest.x0, gest.y0, p[0], p[1]]; draw(); return; }
    if (!gest.moved) { if (Math.hypot(p[0] - gest.x0, p[1] - gest.y0) < 8) return; gest.moved = true; gest.x = p[0]; gest.y = p[1]; return; }
    var dx = p[0] - gest.x, dy = p[1] - gest.y; gest.x = p[0]; gest.y = p[1];
    if (gest.kind === 'pan') { cam.ox += dx; cam.oy += dy; cam.auto = false; } else { cam.az -= dx * 0.009; cam.el = clamp(cam.el + dy * 0.009, -1.5, 1.5); }
    moving();
  }
  function onUp(e) {
    if (!(e.pointerId in ptrs)) return;
    delete ptrs[e.pointerId];
    var n = nPtr(); if (n < 2) still();
    if (gest && gest.kind === 'box' && gest.moved && n === 0) { var bx = ui.box; ui.box = null; if (bx && e.type !== 'pointercancel') { if (ui.mode === 'erase') rmBox(bx); else boxSelect(bx); } else draw(); }
    if (gest && (gest.kind === 'turn' || gest.kind === 'pan' || gest.kind === 'box') && !gest.moved && !gest.btn && n === 0 && e.type !== 'pointercancel' && Date.now() - gest.t < 800) tap(gest.x0, gest.y0);
    if (n === 0) { gest = null; saveSoon(); }
    else if (n === 1) gest = { kind: 'wait' };   // after a pinch the finger that stays down does nothing until it lifts too
    else anchor2();
  }
  function onWheel(e) { var p = pos(e), dy = +e.deltaY; disarmS(); if (FLY) { FLY = null; still(); } if (e.cancelable) e.preventDefault(); if (!isFinite(dy)) return; zoomAt(p[0], p[1], Math.exp(-clamp(dy, -200, 200) * 0.0022)); draw(); saveSoon(); }
  /* the named edge or face at a point of the screen, among those the test accepts: a label first, then an edge close by, then the face under the finger */
  function regionAt(x, y, ok) {
    var i, best = null, bd = 24 * 24;
    for (i = hits.length - 1; i >= 0; i--) { var h = hits[i]; if (x >= h.x0 && x <= h.x1 && y >= h.y0 && y <= h.y1 && ok(h.r)) return h.r; }
    EX.regions.forEach(function (r) {
      if (r.type !== 'edge' || !ok(r)) return;
      for (var q = 0; q < r.segs.length; q += 2) {
        var a = r.segs[q], b = r.segs[q + 1]; if (!vis(a) || !vis(b)) continue;
        var ax = sx(a), ay = sy(a), bx = sx(b), by = sy(b), dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy, t = l2 > 0 ? clamp(((x - ax) * dx + (y - ay) * dy) / l2, 0, 1) : 0, d = (x - ax - t * dx) * (x - ax - t * dx) + (y - ay - t * dy) * (y - ay - t * dy);
        if (d < bd) { bd = d; best = r; }
      }
    });
    /* an edge right under the finger is taken; one that is only near gives way to a face that can be picked there */
    var face = faceAt(x, y, ok);
    if (best && (!face || bd < 8 * 8)) return best;
    return face;
  }
  function faceAt(x, y, ok) {
    var px = Math.floor(x * rs), py = Math.floor(y * rs), i; if (px < 0 || py < 0 || px >= bw || py >= bh) return null;
    var id = idb[py * bw + px]; if (!id) return null;
    if (SHELL) { for (i = 0; i < EX.regions.length; i++) { var r = EX.regions[i]; if (r.elems && ok(r) && EX.blocks[id - 1] && FR[EX.blocks[id - 1].e0] === i) return r; } return null; }
    return id <= EX.regions.length && ok(EX.regions[id - 1]) ? EX.regions[id - 1] : null;
  }
  function nearNode(x, y) {
    var best = -1, bd = 30 * 30;
    for (var i = 0; i < nn; i++) { var d = (sx(i) - x) * (sx(i) - x) + (sy(i) - y) * (sy(i) - y); if (d < bd && vis(i)) { bd = d; best = i; } }
    return best;
  }
  /* ---------- loads on single nodes, element edges and element faces ---------- */
  var PK = { n: 'node', e: 'element edge', f: 'element face' };
  function pickUnit(t) { return t === 'n' ? 'kN' : t === 'e' ? 'kN/m' : SHELL ? 'kPa' : 'MPa'; }
  function pickFac(t) { return t === 'f' && !SHELL ? 1e6 : 1e3; }
  function pickText(p) { return (p.t === 'f' ? presText(p.v) : n3(p.v / pickFac(p.t)) + ' ' + pickUnit(p.t)) + (p.d === 'w' ? ' wind' : ''); }
  function pickKey(p) { var e = FEMSX.pickEnt(EX, p); return e ? e.key : ''; }
  function nodeAt(n) { var X = EX.model.X; return [X[3 * n], X[3 * n + 1], X[3 * n + 2]]; }
  /* where a point of the model is on the screen, in CSS pixels */
  function scr(B, v) { return [cam.ox + cam.s * (v[0] * B.r[0] + v[1] * B.r[1] + v[2] * B.r[2]), cam.oy - cam.s * (v[0] * B.u[0] + v[1] * B.u[1] + v[2] * B.u[2])]; }
  function edgeHit(x, y) {
    var best = -1, bd = 22 * 22;
    for (var q = 0; q < EL.length; q += 2) {
      var a = EL[q], b = EL[q + 1]; if (!vis(a) && !vis(b)) continue;
      var ax = sx(a), ay = sy(a), dx = sx(b) - ax, dy = sy(b) - ay, l2 = dx * dx + dy * dy, t = l2 > 0 ? clamp(((x - ax) * dx + (y - ay) * dy) / l2, 0, 1) : 0, ex = ax + t * dx - x, ey = ay + t * dy - y, d = ex * ex + ey * ey;
      if (d < bd) { bd = d; best = q; }
    }
    if (best < 0) return null;
    var A = nodeAt(EL[best]), Bq = nodeAt(EL[best + 1]);
    return { t: 'e', at: [(A[0] + Bq[0]) / 2, (A[1] + Bq[1]) / 2, (A[2] + Bq[2]) / 2] };
  }
  /* the element face under the finger: the nearest one that is drawn there */
  function faceHit(x, y) {
    var B = basis(), d = B.d, px = x * rs, py = y * rs, best = -1, bz = -Infinity, i, k;
    function inTri(a, b, c) {
      var ax = XS[a], ay = YS[a], area = (XS[b] - ax) * (YS[c] - ay) - (YS[b] - ay) * (XS[c] - ax); if (!(Math.abs(area) > 1e-9)) return null;
      var w1 = ((px - ax) * (YS[c] - ay) - (py - ay) * (XS[c] - ax)) / area, w2 = ((XS[b] - ax) * (py - ay) - (YS[b] - ay) * (px - ax)) / area, w0 = 1 - w1 - w2;
      return w0 >= -1e-6 && w1 >= -1e-6 && w2 >= -1e-6 ? w0 * ZS[a] + w1 * ZS[b] + w2 * ZS[c] : null;
    }
    for (i = 0; i < nF; i++) {
      var o = 4 * i, a = FN[o], b = FN[o + 1], c = FN[o + 2], e = FN[o + 3];
      if (CL && C[a] > 0 && C[b] > 0 && C[c] > 0 && C[e] > 0) continue;
      if (!SHELL && !CL) {
        var ux = W0[3 * c] - W0[3 * a], uy = W0[3 * c + 1] - W0[3 * a + 1], uz = W0[3 * c + 2] - W0[3 * a + 2], vx = W0[3 * e] - W0[3 * b], vy = W0[3 * e + 1] - W0[3 * b + 1], vz = W0[3 * e + 2] - W0[3 * b + 2];
        if ((uy * vz - uz * vy) * d[0] + (uz * vx - ux * vz) * d[1] + (ux * vy - uy * vx) * d[2] <= 0) continue;
      }
      var z = inTri(a, b, c); if (z === null) z = inTri(a, c, e);
      if (z !== null && z > bz) { bz = z; best = i; }
    }
    return best < 0 ? null : faceObj(best, d);
  }
  function faceObj(i, d) {
    var at = [0, 0, 0], k; for (k = 0; k < 4; k++) { var P = nodeAt(FN[4 * i + k]); at[0] += P[0] / 4; at[1] += P[1] / 4; at[2] += P[2] / 4; }
    var o2 = { t: 'f', at: at };
    if (SHELL) { var R = FEMS.frame4(FEMS.elemX(EX.model, i, 4)).R; o2.s = R[6] * d[0] + R[7] * d[1] + R[8] * d[2] > 0 ? -1 : 1; }   // it pushes away from the side it was tapped on
    return o2;
  }
  /* a face that the eye sees: not cut away, and on a solid turned towards the eye */
  function faceShown(i, d) {
    var a = FN[4 * i], b = FN[4 * i + 1], c = FN[4 * i + 2], e = FN[4 * i + 3];
    if (CL && C[a] > 0 && C[b] > 0 && C[c] > 0 && C[e] > 0) return false;
    if (SHELL || CL) return true;
    var ux = W0[3 * c] - W0[3 * a], uy = W0[3 * c + 1] - W0[3 * a + 1], uz = W0[3 * c + 2] - W0[3 * a + 2], vx = W0[3 * e] - W0[3 * b], vy = W0[3 * e + 1] - W0[3 * b + 1], vz = W0[3 * e + 2] - W0[3 * b + 2];
    return (uy * vz - uz * vy) * d[0] + (uz * vx - ux * vz) * d[1] + (ux * vy - uy * vx) * d[2] > 0;
  }
  /* a box dragged in Select: the nodes, edges or faces that lie fully inside it and can be seen are added */
  function boxSelect(b) {
    if (raf) drawNow();
    var x0 = Math.min(b[0], b[2]), x1 = Math.max(b[0], b[2]), y0 = Math.min(b[1], b[3]), y1 = Math.max(b[1], b[3]), B = basis(), ks = selKeys(), add = 0, i;
    function inb(n) { var x = sx(n), y = sy(n); return x >= x0 && x <= x1 && y >= y0 && y <= y1; }
    function put(h) { var k = keyOf(h); if (!k || ks[k]) return; ks[k] = 1; ui.sels[h.t].push(h); add++; }
    if (ui.sf === 'n') { for (i = 0; i < nn; i++) if (inb(i) && vis(i)) put({ t: 'n', at: nodeAt(i) }); }
    else if (ui.sf === 'e') {
      for (i = 0; i < EL.length; i += 2) {
        var a = EL[i], c = EL[i + 1]; if (!inb(a) || !inb(c) || !(vis(a) || vis(c))) continue;
        var A = nodeAt(a), Cc = nodeAt(c); put({ t: 'e', at: [(A[0] + Cc[0]) / 2, (A[1] + Cc[1]) / 2, (A[2] + Cc[2]) / 2] });
      }
    } else for (i = 0; i < nF; i++) if (inb(FN[4 * i]) && inb(FN[4 * i + 1]) && inb(FN[4 * i + 2]) && inb(FN[4 * i + 3]) && faceShown(i, B.d)) put(faceObj(i, B.d));
    if (add) toast(selName(ui.sf, add) + ' added. ' + selName(ui.sf, curSel().length) + ' selected now.'); else toast('Nothing new lies fully inside that box. Drag a larger one round the ' + PK[ui.sf].replace('element ', '') + 's you want.');
    sync(); draw();
  }
  function pickHit(x, y) {
    if (ui.sf === 'n') { var n = nearNode(x, y); return n < 0 ? null : { t: 'n', at: nodeAt(n) }; }
    return ui.sf === 'e' ? edgeHit(x, y) : faceHit(x, y);
  }
  function newPick(h) {
    var o = { t: h.t, at: h.at, v: h.t === 'f' && !SHELL ? 1e6 : 10e3, d: h.t === 'f' ? 'n' : [0, 0, -1], lv: EX.level };
    if (h.t === 'f' && SHELL) o.s = h.s || 1;
    return o;
  }
  /* the placed load nearest a point of the screen, within reach of a finger, or -1 */
  function markNear(x, y) {
    var B = basis(), best = null, bd = 24 * 24;
    [[pts(), 1], [psups(), 2]].forEach(function (L) { L[0].forEach(function (p, i) { var q = scr(B, p.at), d = (q[0] - x) * (q[0] - x) + (q[1] - y) * (q[1] - y); if (d < bd - 1e-9) { bd = d; best = { list: L[0], i: i, p: p, what: L[1] }; } }); });
    return best;
  }
  function tap(x, y) {
    if (raf) drawNow();
    if (SPOT) { takeSpot(x, y); return; }
    if (ui.mode === 'select' || ((ui.mode === 'support' || ui.mode === 'load') && ui.pk === 'sel')) {
      var h = pickHit(x, y);
      if (!h) { toast('Tap on ' + (ui.sf === 'n' ? 'a node' : ui.sf === 'e' ? 'an element edge' : 'an element face') + ' to select it.'); return; }
      toggleSel(h); hideToast(); sync(); draw(); return;
    }
    if (ui.mode === 'erase' && (pts().length || psups().length)) {
      var mk = markNear(x, y);
      if (mk) { erase(mk.what, function () { mk.list.splice(mk.list.indexOf(mk.p), 1); }, (mk.what === 1 ? 'Load' : 'Support') + ' removed from the ' + PK[mk.p.t] + '.'); return; }
    }
    if (ui.mode === 'heat') {
      var hr = regionAt(x, y, function () { return true; });
      if (!hr) { toast('Tap one of the named edges or faces to heat or cool it.'); return; }
      ui.sel = hr.name; hideToast(); sync(); draw(); return;
    }
    if (ui.mode === 'support' || ui.mode === 'load') {
      var sup = ui.mode === 'support', r = regionAt(x, y, function (q) { return sup ? q.sup.length > 0 : q.loads.length > 0; });
      if (!r) { toast(sup ? 'Tap one of the named edges or faces to choose how it is held.' : 'Tap one of the named edges or faces to put a load on it.'); return; }
      ui.sel = r.name; hideToast(); sync(); draw();
    } else if (ui.mode === 'erase') {
      var q = regionAt(x, y, carries);
      if (!q) { if (!undoCfg) toast(!nCarried() ? 'There is nothing left to erase.' : nCarried() === 1 && CFG.g ? 'Only the own weight is left. Tap Remove own weight below.' : 'Tap a named edge or face to remove its load or support.'); return; }
      var ld = loaded(q);   // a load goes first; a second tap takes the support
      erase(ld ? 1 : 2, function () { if (ld) CFG.loads = CFG.loads.filter(function (l) { return l.r !== q.name; }); else delete CFG.sup[q.name]; }, (ld ? 'Load' : 'Support') + ' removed from ' + lower(q.name) + '.');
    } else if (ui.mode === 'result' && ui.result) { if (FEMHot.hit(ui.pinBox, x, y)) { goPin(); return; } ui.probe = nearNode(x, y); draw(); }
  }

  /* ---------- removing many loads and supports at once: those inside a box, or those on the selection ---------- */
  function rmCancel() { ui.rm.items = null; ui.rm.src = ''; }
  function rmKind(x) { return x.k === 'ps' || x.k === 'rs' ? 'sup' : 'load'; }
  /* what is marked and still there, of the kind chosen on the row */
  function rmList() {
    var it = ui.rm.items; if (!it) return [];
    return it.filter(function (x) {
      if (ui.rm.what !== 'both' && ui.rm.what !== rmKind(x)) return false;
      return x.k === 'pl' ? pts().indexOf(x.p) >= 0 : x.k === 'ps' ? psups().indexOf(x.p) >= 0 : x.k === 'rs' ? !!CFG.sup[x.r] : !!(loadOn(x.r) && loadOn(x.r).v);
    });
  }
  function rmWords(L) {
    var nl = 0, ns = 0; L.forEach(function (x) { if (rmKind(x) === 'sup') ns++; else nl++; });
    var a = []; if (nl) a.push(grp(nl) + (nl === 1 ? ' load' : ' loads')); if (ns) a.push(grp(ns) + (ns === 1 ? ' support' : ' supports'));
    return a.join(' and ');
  }
  function rmWhatWords() { return ui.rm.what === 'both' ? 'loads or supports' : ui.rm.what === 'sup' ? 'supports' : 'loads'; }
  function rmSay(where) {
    var L = rmList();
    toast(L.length ? rmWords(L) + ' ' + where + '. Press Remove to take ' + (L.length === 1 ? 'it' : 'them') + ' away.' : 'There are no ' + rmWhatWords() + ' ' + where + '.' + (CFG.g && ui.rm.what !== 'sup' ? ' The own weight is removed with its own button.' : ''));
  }
  /* the nodes a mark sits on: its node, the ends of its edge or the corners of its face */
  function markNodes(p) { return FEMSX.pickNodes(entOf(p)); }
  function rmBox(b) {
    if (raf) drawNow();
    var x0 = Math.min(b[0], b[2]), x1 = Math.max(b[0], b[2]), y0 = Math.min(b[1], b[3]), y1 = Math.max(b[1], b[3]), B = basis(), it = [];
    function inb(x, y) { return x >= x0 && x <= x1 && y >= y0 && y <= y1; }
    function inN(n) { return inb(sx(n), sy(n)); }
    function mark(p) { var q = scr(B, p.at), e = entOf(p); if (!inb(q[0], q[1])) return false; if (!e) return true; return e.f !== undefined ? faceShown(e.f, B.d) || e.q.some(vis) : FEMSX.pickNodes(e).some(vis); }
    pts().forEach(function (p) { if (mark(p)) it.push({ k: 'pl', p: p }); });
    psups().forEach(function (p) { if (mark(p)) it.push({ k: 'ps', p: p }); });
    EX.regions.forEach(function (r) {
      if (!carries(r) || !r.nodes.every(inN) || !r.nodes.some(vis)) return;
      if (loaded(r)) it.push({ k: 'rl', r: r.name });
      if (CFG.sup[r.name]) it.push({ k: 'rs', r: r.name });
    });
    ui.rm.items = it; ui.rm.src = 'box'; rmSay('lie fully inside the box'); sync(); draw();
  }
  function rmSel() {
    var ks = {}, nE = {}, nFc = {}, any = 0;
    ['n', 'e', 'f'].forEach(function (t) { ui.sels[t].forEach(function (h) { var k = keyOf(h); if (!k) return; ks[k] = 1; any++; markNodes(h).forEach(function (n) { if (t !== 'f') nE[n] = 1; if (t !== 'e') nFc[n] = 1; }); }); });
    if (!any) { toast('Nothing is selected for this. Use the Select tool to pick nodes, edges or faces first, by tap or with a box.'); return; }
    var it = [];
    pts().forEach(function (p) { if (ks[keyOf(p)]) it.push({ k: 'pl', p: p }); });
    psups().forEach(function (p) { if (ks[keyOf(p)]) it.push({ k: 'ps', p: p }); });
    /* a named edge is on the selection when the selected nodes and edges cover all of it, a named face when the selected nodes and faces do */
    EX.regions.forEach(function (r) {
      if (!carries(r)) return;
      var cov = r.type === 'edge' ? nE : nFc; if (!r.nodes.every(function (n) { return cov[n]; })) return;
      if (loaded(r)) it.push({ k: 'rl', r: r.name });
      if (CFG.sup[r.name]) it.push({ k: 'rs', r: r.name });
    });
    ui.rm.items = it; ui.rm.src = 'sel'; rmSay('are on the selection'); sync(); draw();
  }
  function doRm() {
    var L = rmList(); if (!L.length) { rmCancel(); sync(); draw(); return; }
    var w = rmWords(L), sup = L.some(function (x) { return rmKind(x) === 'sup'; });
    var gpl = L.filter(function (x) { return x.k === 'pl'; }).map(function (x) { return x.p; }), gps = L.filter(function (x) { return x.k === 'ps'; }).map(function (x) { return x.p; });
    var grl = {}, grs = {}; L.forEach(function (x) { if (x.k === 'rl') grl[x.r] = 1; if (x.k === 'rs') grs[x.r] = 1; });
    erase(sup ? 2 : 1, function () {
      CFG.pts = pts().filter(function (p) { return gpl.indexOf(p) < 0; });
      CFG.psup = psups().filter(function (p) { return gps.indexOf(p) < 0; });
      CFG.loads = CFG.loads.filter(function (l) { return !grl[l.r]; });
      Object.keys(grs).forEach(function (k) { delete CFG.sup[k]; });
    }, 'Removed ' + w + '.');
  }
  /* what Remove would take, ringed in the load colour */
  function drawRm(B) {
    var L = rmList(); if (!L.length) return;
    ctx.setLineDash([]); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    L.forEach(function (x) {
      var q;
      if (x.k === 'pl' || x.k === 'ps') {   // a face is tinted, an edge drawn thick, a node ringed
        var e = entOf(x.p), ns = FEMSX.pickNodes(e);
        if (ns.length > 1) {
          ctx.beginPath(); ns.forEach(function (n, j) { var q2 = scr(B, nodeAt(n)); if (j) ctx.lineTo(q2[0], q2[1]); else ctx.moveTo(q2[0], q2[1]); });
          if (ns.length > 2) { ctx.closePath(); ctx.globalAlpha = 0.38; ctx.fillStyle = pal.load; ctx.fill(); ctx.globalAlpha = 1; ctx.strokeStyle = pal.load; ctx.lineWidth = 1.4; ctx.stroke(); }
          else { ctx.globalAlpha = 0.5; ctx.strokeStyle = pal.load; ctx.lineWidth = 8; ctx.stroke(); ctx.globalAlpha = 1; }
          return;
        }
        q = scr(B, x.p.at);
      }
      else { var r = region(x.r); if (r && r.type === 'edge' && edgePath(r)) { ctx.globalAlpha = 0.4; ctx.strokeStyle = pal.load; ctx.lineWidth = 10; ctx.stroke(); ctx.globalAlpha = 1; } var sp = spot(r); q = sp ? [sp.x, sp.y] : null; }
      if (!q) return;
      ctx.strokeStyle = pal.halo; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(q[0], q[1], 13, 0, 2 * PI); ctx.stroke();
      ctx.strokeStyle = pal.load; ctx.lineWidth = 2.6; ctx.stroke();
    });
  }
  /* ---------- controls ---------- */
  function toast(msg, kind, ms, undo) {
    var t = $('toastS'); if (!ui.on || !t) return; undoCfg = null; t.className = (kind || '') + (undo ? ' act' : ''); t.textContent = '';
    if (undo) { var a = document.createElement('span'), b = document.createElement('button'); a.textContent = msg; b.id = 'bSUndo'; b.textContent = 'Undo'; t.appendChild(a); t.appendChild(b); undoCfg = undo; }
    else t.textContent = msg;
    t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(hideToast, ms || 3600);
  }
  function hideToast() { clearTimeout(toastTimer); undoCfg = null; var t = $('toastS'); if (t) t.hidden = true; }
  /* The message of a job that can be stopped. Later calls change only the words, so a finger on its Stop button is not lost. */
  function working(msg) {
    var t = $('toastS'); if (!ui.on || !t) return;
    var s = t.firstChild;
    if (t.hidden || t.className !== 'act work' || !s || s.nodeType !== 1) {
      undoCfg = null; t.className = 'act work'; t.textContent = '';
      s = document.createElement('span'); var b = document.createElement('button'); b.id = 'bSStop'; b.textContent = 'Stop'; t.appendChild(s); t.appendChild(b);
      t.hidden = false;
    }
    if (s.textContent !== msg) s.textContent = msg;
    clearTimeout(toastTimer); toastTimer = setTimeout(hideToast, 30000);   // the watch renews it every second while the job runs
  }
  /* Erase and Clear all can be taken back, one step at a time, for as long as their message is on show.
     what: 1 a load went, 2 a support went, as for changed(). */
  function snap() { return JSON.stringify({ sup: CFG.sup, loads: CFG.loads, g: CFG.g, pts: pts(), psup: psups() }); }
  function erase(what, act, msg) {
    var u = undoCfg, stack = u && u.id === S.id && u.cfg === CFG ? u.stack : [];
    stack.push({ s: snap(), what: what }); act(); changed(what); syncInfo();
    toast(msg, '', 7000, { id: S.id, cfg: CFG, stack: stack });
  }
  function undoErase() {
    var u = undoCfg; if (!u || u.id !== S.id || u.cfg !== CFG || !u.stack.length) { hideToast(); return; }
    var st = u.stack.pop(), q = JSON.parse(st.s); CFG.sup = q.sup; CFG.loads = q.loads; CFG.g = q.g; CFG.pts = q.pts || []; CFG.psup = q.psup || []; changed(st.what); syncInfo();
    if (u.stack.length) toast('Brought back.', '', 7000, { id: S.id, cfg: CFG, stack: u.stack }); else toast('Brought back.');
  }
  var armS = 0, armSAt = 0;
  function disarmS() { if (!armS) return; clearTimeout(armS); armS = 0; var b = $('bSClearAll'); b.textContent = 'Clear all'; b.classList.remove('on'); }
  function newLoad(r, k) {
    var d = null; EX.def.loads.forEach(function (l) { if (l.r === r.name && l.k === k && l.v) d = l; });
    var o = { r: r.name, k: k, v: d ? d.v : k === 'p' ? (SHELL ? 10e3 : 10e6) : k === 'f' ? 100e3 : k === 'w' ? 1e3 : k === 'h' ? SEA : 1000e3 };
    if (k === 'f') o.d = d && d.d ? d.d.slice() : [0, 0, -1];
    if (k === 'h') o.top = topOf(EX, r);
    return o;
  }
  function setKind(k) {
    var r = region(ui.sel); if (!r) return;
    CFG.loads = CFG.loads.filter(function (l) { return l.r !== r.name; });
    if (k !== 'none' && r.loads.indexOf(k) >= 0) CFG.loads.push(newLoad(r, k));
    changed(1);
  }
  function sync() {
    if (ui.rg) ui.rg.sync();
    if (!EX) return;
    FEMMeter.mesh('3s', meshKey(), meshSize);
    disarmS(); $('bSNoGrav').hidden = !CFG.g;
    each('#toolsS button[data-ms]', function (b) { b.classList.toggle('on', b.getAttribute('data-ms') === ui.mode); });
    $('bSModes').classList.toggle('on', ui.mode === 'modes'); FEMCount.show('s', S.nm);
    ['View', 'Select', 'Support', 'Load', 'Erase', 'Result', 'Modes'].forEach(function (n) { $('oS' + n).hidden = n.toLowerCase() !== ui.mode; });
    var hot = !!(ui.result && ui.result.heat); if (hot) $('oSResult').hidden = true;   // temperatures have a row of their own (uiheat.js)
    each('[data-sew]', function (b) { b.classList.toggle('on', b.getAttribute('data-sew') === ui.rm.way); });
    each('[data-srw]', function (b) { b.classList.toggle('on', b.getAttribute('data-srw') === ui.rm.what); });
    var rl = rmList(), nsel = ui.sels.n.length + ui.sels.e.length + ui.sels.f.length;
    $('sEraseHint').textContent = ui.rm.items ? (rl.length ? rmWords(rl) + (ui.rm.src === 'box' ? ' inside the box' : ' on the selection') : 'No ' + rmWhatWords() + ' there') : ui.rm.way === 'box' ? 'Drag a box round the loads and supports to remove.' : 'Tap a named edge or face to remove its load or support.';
    $('bSRmSel').hidden = !nsel; $('bSRm').hidden = !rl.length; $('bSRm').textContent = 'Remove ' + rmWords(rl); $('bSRmNo').hidden = !ui.rm.items;
    $('tSMesh').classList.toggle('on', S.mesh);
    var cl = S.clip, sl = $('clipSPos'), st = clipStep(cl.axis), lo = BX[cl.axis][0], hi = BX[cl.axis][1];
    $('tSClip').classList.toggle('on', cl.on); $('clipS').hidden = !cl.on || !(ui.mode === 'view' || ui.mode === 'result' || ui.mode === 'modes'); $('hSView').hidden = cl.on;
    each('[data-cs]', function (b) { var x = +b.getAttribute('data-cs'); b.classList.toggle('on', x === cl.axis); b.disabled = !(BX[x][1] - BX[x][0] > CEPS); });
    sl.min = lo; sl.max = hi; sl.step = 'any'; sl.value = clipPos(); sl.setAttribute('aria-valuetext', clipText());
    $('bSClipDn').setAttribute('aria-label', 'Move the plane back ' + trim(st, 4) + ' m'); $('bSClipUp').setAttribute('aria-label', 'Move the plane on ' + trim(st, 4) + ' m');
    var r = region(ui.sel), h = '';
    if (ui.mode === 'support') {
      var ok = ui.pk === 'part' && !!(r && r.sup.length); $('hSSup').hidden = ok || ui.pk !== 'part'; $('selSSup').hidden = !ok; $('supSBtns').hidden = !ok;
      if (ok) {
        var cur = CFG.sup[r.name] || 'free';
        $('selSSup').textContent = r.name;
        h = '<button class="chip' + (cur === 'free' ? ' on' : '') + '" data-sup="free">Free</button>';
        r.sup.forEach(function (s) { h += '<button class="chip' + (cur === s.k ? ' on' : '') + '" data-sup="' + esc(s.k) + '">' + esc(s.label) + '</button>'; });
        $('supSBtns').innerHTML = h;
      }
    }
    if (ui.mode === 'load') {
      var okL = ui.pk === 'part' && !!(r && r.loads.length), l = okL ? loadOn(r.name) : null, inp = $('loadSVal');
      $('hSLoad').hidden = okL || ui.pk !== 'part'; $('selSLoad').hidden = !okL; $('kindS').hidden = !okL; $('valSWrap').hidden = !l; $('dirsS').hidden = !(l && l.k === 'f');
      if (okL) {
        $('selSLoad').textContent = r.name;
        h = '<button data-kind="none"' + (l ? '' : ' class="on"') + '>None</button>';
        r.loads.forEach(function (k) { h += '<button data-kind="' + k + '"' + (l && l.k === k ? ' class="on"' : '') + '>' + KIND[k] + '</button>'; });
        $('kindS').innerHTML = h;
      }
      if (l) {
        $('loadSUnit').textContent = l.k === 'h' ? 'm, water level' : unitOf(l.k);
        if (document.activeElement !== inp) showVal(l);
        if (l.k === 'f') each('[data-ds]', function (b) { var q = b.getAttribute('data-ds'); if (q === 'vec') { b.classList.toggle('on', !!l.dv); return; } var a = +q.charAt(0), sg = q.charAt(1) === '-' ? -1 : 1; b.classList.toggle('on', !l.dv && Math.abs(l.d[a] - sg) < 1e-6); });
      }
      var fv = !!(okL && l && l.k === 'f' && l.dv);
      $('vecS').hidden = !fv;
      if (fv) { vecInputs('vs', l.dv); $('vsComp').textContent = l.v ? '= ' + compText(l.d, l.v / 1e3, 'kN') : 'Enter a value to see its X, Y and Z parts.'; }
      $('tSGrav').classList.toggle('on', !!CFG.g);
    }
    syncSel();
    if (ui.result && !hot) {
      var sf = fieldOf(S.field), sc = sf.signed ? curField() : null;
      var su = resUnit('s'), sk = FEMRange.factor('s', su);
      $('resSMax').textContent = EX.sea && EX.sea.nrel && sf.id === 'vm' ? seaLine(ui.result) : sf.id === 'u' ? 'Largest movement ' + fmtR(ui.result.maxU, 'u') : sc ? sf.name + ' ' + FEMRange.num(sc.lo * sk) + ' to ' + FEMRange.num(sc.hi * sk) + ' ' + su : 'Largest stress ' + (SK && hotOf(sf, ui.result).d[1] > 1.001 * ui.result.maxVm && EX.model.conn.length ? 'in the ' + (SHELL ? 'plates ' : 'cells ') : '') + fmtR(ui.result.maxVm, 's') + peakAt(ui.result);
      $('bSPeak').hidden = !(ui.pin || ui.look); $('bSPeak').classList.toggle('on', !!ui.peak); $('bSPeak').setAttribute('aria-pressed', ui.peak ? 'true' : 'false');
      $('resSField').value = sf.id; $('resSField').disabled = !!ui.result.light;
      $('faceS').hidden = !(SHELL && sf.signed);
      each('[data-face]', function (b) { b.classList.toggle('on', +b.getAttribute('data-face') === S.face); });
      $('resSScale').textContent = 'shown ×' + trim(ui.scale, 2);
      if ($('bSTime')) $('bSTime').hidden = !!ui.result.th || !!ui.result.ml || FEMS.hasParts(EX.model);   // the run in time follows the loads alone
    }
    if (ui.modes) {
      var md = ui.modes.list[ui.modeIx];
      $('resSMode').textContent = 'Mode ' + (ui.modeIx + 1) + ' of ' + ui.modes.list.length + ': ' + f3(md.f) + ' Hz';
      $('resSAmp').textContent = 'swing ×' + trim(ui.amp, 2);
      $('bSPlay').textContent = ui.play ? 'Pause' : 'Play'; $('bSPlay').hidden = calm;
    }
    var b = document.querySelector('#top .brand'); if (b && ui.on) b.textContent = EX.title;
    if (window.FEMHeatUI) window.FEMHeatUI.sync();
    if (window.FEMMLUI) window.FEMMLUI.sync();
  }
  /* the load row with the Node, Edge and Face filter, and the direction of a force as a vector */
  function vecInputs(pre, d) { [0, 1, 2].forEach(function (i) { var el = $(pre + i); if (document.activeElement !== el) el.value = trim(+d[i], 4); }); }
  function readVec(pre) { return [0, 1, 2].map(function (i) { var v = parseFloat($(pre + i).value); return isFinite(v) ? v : 0; }); }
  function axisOf(d) { if (!Array.isArray(d)) return ''; var nz = [0, 1, 2].filter(function (i) { return Math.abs(d[i]) > 1e-12; }); return nz.length === 1 ? nz[0] + (d[nz[0]] < 0 ? '-' : '+') : ''; }
  /* the selection: Node, Edge or Face picked by tap or by box, shared by Support and Load */
  var ents = new WeakMap();
  function entOf(p) { var c = ents.get(p); if (c && c.ex === EX) return c.e; var e = FEMSX.pickEnt(EX, p); ents.set(p, { ex: EX, e: e }); return e; }
  function keyOf(p) { var e = entOf(p); return e ? e.key : ''; }
  function curSel() { return ui.sels[ui.sf]; }
  function clearSel() { ui.sels = { n: [], e: [], f: [] }; }
  function selKeys() { var o = {}; curSel().forEach(function (h) { o[keyOf(h)] = 1; }); return o; }
  function toggleSel(h) {
    var k = keyOf(h); if (!k) return 0;
    var L = ui.sels[h.t], ix = -1; L.forEach(function (q, i) { if (keyOf(q) === k) ix = i; });
    if (ix >= 0) { L.splice(ix, 1); return -1; }
    L.push(h); return 1;
  }
  function addSel(h) { var ks = selKeys(), k = keyOf(h); if (!k || ks[k]) return 0; ui.sels[h.t].push(h); return 1; }
  function selName(t, n) { return grp(n) + ' ' + PK[t].replace('element ', '') + (n === 1 ? '' : 's'); }
  function onSel(list) { var ks = selKeys(), out = []; list.forEach(function (p, i) { if (ks[keyOf(p)]) out.push(i); }); return out; }
  function selTemplate() { var ix = onSel(pts()); return ix.length ? pts()[ix[0]] : null; }
  /* puts a load on every selected spot that has none, like the first one that has, then lets fn change each */
  function applyLoad(fn, quiet) {
    var tp = selTemplate(), have = {}; pts().forEach(function (p) { have[keyOf(p)] = p; });
    curSel().forEach(function (h) {
      var k = keyOf(h), p = have[k];
      if (!p) { p = newPick(h); if (tp) { p.v = tp.v; p.d = Array.isArray(tp.d) ? tp.d.slice() : tp.d; if (tp.vec) p.vec = true; if (tp.wd) p.wd = tp.wd.slice(); } pts().push(p); have[k] = p; }
      if (fn) fn(p);
    });
    if (!quiet) changed(1);
  }
  function selSupKind() { var ix = onSel(psups()), L = curSel(); if (!L.length || ix.length !== L.length) return ix.length ? '' : 'free'; var k = psups()[ix[0]].k; return ix.every(function (i) { return psups()[i].k === k; }) ? k : ''; }
  function setSelSup(k) {
    var ks = selKeys(), keep = psups().filter(function (p) { return !ks[keyOf(p)]; });
    if (k !== 'free') curSel().forEach(function (h) { keep.push({ t: h.t, at: h.at.slice(), k: k, lv: EX.level }); });
    CFG.psup = keep; changed(2);
  }
  function selLine() {
    var L = curSel(); if (!L.length) return '';
    if (L.length > 1) return selName(ui.sf, L.length) + ' selected';
    var p = L[0]; return (p.t === 'n' ? 'Node' : p.t === 'e' ? 'Element edge' : 'Element face') + ' at x ' + f3(p.at[0]) + ', y ' + f3(p.at[1]) + ', z ' + f3(p.at[2]) + ' m';
  }
  function selHint() { return ui.sw === 'box' && ui.mode === 'select' ? 'Drag a box. The ' + PK[ui.sf].replace('element ', '') + 's that lie fully inside it are added.' : 'Tap ' + (ui.sf === 'n' ? 'nodes' : ui.sf === 'e' ? 'element edges' : 'element faces') + ' to select them. Tap one again to drop it.'; }
  function syncSel() {
    var L = curSel(), n = L.length, sm = ui.pk === 'sel';
    each('[data-pk]', function (b) { b.classList.toggle('on', b.getAttribute('data-pk') === ui.pk); });
    each('[data-sf]', function (b) { b.classList.toggle('on', b.getAttribute('data-sf') === ui.sf); });
    each('[data-sw]', function (b) { b.classList.toggle('on', b.getAttribute('data-sw') === ui.sw); });
    each('.selF', function (b) { b.hidden = ui.mode !== 'select' && !sm; });
    each('.selC', function (b) { b.hidden = ui.mode !== 'select' && !sm; b.textContent = n ? selLine() : selHint(); b.className = 'selC ' + (n ? 'resmax' : 'hint'); });
    each('.selClr', function (b) { b.hidden = !n || (ui.mode !== 'select' && !sm); });
    if (ui.mode === 'support') {
      $('psupBtns').hidden = !sm || !n;
      if (sm && n) {
        var cur = selSupKind(), h = '<button class="chip' + (cur === 'free' ? ' on' : '') + '" data-psup="free">Free</button>';
        Object.keys(SUPK).forEach(function (k) { if (k === 'pin' && !SHELL) return; h += '<button class="chip' + (cur === k ? ' on' : '') + '" data-psup="' + k + '">' + SUPK[k] + '</button>'; });
        $('psupBtns').innerHTML = h;
      }
    }
    if (ui.mode !== 'load') return;
    var p = sm && n ? selTemplate() : null;
    $('kindP').hidden = !sm || !n;
    if (sm && n) $('kindP').innerHTML = '<button data-pkind="none"' + (p ? '' : ' class="on"') + '>None</button><button data-pkind="load"' + (p ? ' class="on"' : '') + '>' + (ui.sf === 'n' ? 'Point force' : ui.sf === 'e' ? 'Line load' : 'Pressure') + '</button>';
    $('valPWrap').hidden = !p; $('dirsP').hidden = !p;
    var wm = !!(p && p.d === 'w'), vm = !!(p && (wm || (Array.isArray(p.d) && (p.vec || !axisOf(p.d)))));
    $('vecP').hidden = !vm; $('windP').hidden = !wm;
    if (!p) return;
    $('pickSUnit').textContent = pickUnit(p.t);
    var inp = $('pickSVal'); if (document.activeElement !== inp) inp.value = p.v ? String(+(p.v / pickFac(p.t)).toPrecision(6)) : '';
    var ax = vm ? '' : axisOf(p.d);
    each('[data-pd]', function (b) { var q = b.getAttribute('data-pd'); b.classList.toggle('on', q === 'n' ? p.d === 'n' : q === 'w' ? wm : q === 'vec' ? vm && !wm : q === ax); if (q === 'n' || q === 'w') b.hidden = p.t !== 'f'; });
    $('bPFlip').hidden = !(p.t === 'f' && SHELL && p.d === 'n');
    $('pvLbl').textContent = wm ? 'Wind blows along' : 'Direction';
    if (vm) {
      var dv = wm ? p.wd : p.d; vecInputs('pv', dv);
      $('pvComp').textContent = wm ? windText() : p.v ? '= ' + compText(p.d, p.v / pickFac(p.t), pickUnit(p.t)) : 'Enter a value to see its X, Y and Z parts.';
    }
    if (wm) { var wv = $('windV'); if (document.activeElement !== wv) wv.value = p.v ? trim(Math.sqrt(2 * p.v / RHO_AIR), 3) : ''; }
  }
  var RHO_AIR = 1.225;
  /* how many of the selected faces the wind reaches */
  function windText() {
    var ix = onSel(pts()), hit = 0, all = 0;
    ix.forEach(function (i) { var p = pts()[i], e = entOf(p); if (!e || p.d !== 'w') return; all++; if (FEMSX.windOn(EX, p, e).f > 1e-12) hit++; });
    if (all === 1) return hit ? 'The face looks into the wind.' : 'The face looks away from the wind, so it takes none.';
    return hit === all ? 'The wind reaches all ' + selName('f', all) + '.' : 'The wind reaches ' + hit + ' of the ' + selName('f', all) + '. The rest look away from it.';
  }
  function showVal(l) { var v = shown(l); $('loadSVal').value = l.k !== 'h' && !l.v ? '' : String(+(+v).toPrecision(6)); }
  function openSheet(id) { SPOT = null; $('backdrop').hidden = false; $(id).hidden = false; $(id).scrollTop = 0; paused = true; }
  function closeSheets() { $('backdrop').hidden = true; $('modelS').hidden = true; $('detailsS').hidden = true; if (paused) { paused = false; draw(); } }
  /* the cells of a solid model by kind, where there are other kinds than bricks */
  function kinds() {
    var c = EX.model.conn, n = { 8: 0, 6: 0, 5: 0, 4: 0 }, e, NAME = { 8: ' with eight nodes', 6: [' wedge', ' wedges'], 5: [' pyramid', ' pyramids'], 4: [' tetrahedron', ' tetrahedra'] }; for (e = 0; e < c.length / 8; e++) n[FEMS.cellKind(c, e)]++;
    return [8, 6, 5, 4].filter(function (k) { return n[k]; }).map(function (k) { return grp(n[k]) + (k === 8 ? NAME[8] + ' (' + Math.round(100 * n[8] / e) + ' %)' : NAME[k][n[k] === 1 ? 0 : 1]); }).join(', ');
  }
  function countLine() {
    var ne = EX.model.conn.length / (SHELL ? 4 : 8);
    if (EX.model.mid) return grp(ne) + ' solid cells: ' + kinds() + partsLine() + ', ' + grp(nn) + ' nodes, ' + grp(unknowns()) + ' unknowns';
    return (SHELL && !ne ? partsLine().replace(/^, /, '') : grp(ne) + (SHELL ? ' shell elements with 4 nodes' : ' brick elements with 8 nodes') + partsLine()) + ', ' + grp(nn) + ' nodes, ' + grp(unknowns()) + ' unknowns';   // a hull of beams or of cells alone has no shell element to count
  }
  /* the parts that are not elements, counted by kind: ", 8 beams, 24 links, 1 mass" */
  function partsLine() { return partsOf().map(function (q) { return ', ' + grp(q[0]) + ' ' + (q[0] === 1 ? q[1] : q[2]); }).join(''); }
  function partsOf() {
    var m = EX.plates ? EX.plates.model : EX.model, n = { beam: 0, rod: 0, spring: 0, link: 0 }, mass = 0, legs = 0, out = [];
    (m.lines || []).forEach(function (l) { if (n[l.kind] !== undefined) n[l.kind]++; });
    (m.points || []).forEach(function (p) { if (p.m > 0) mass++; if (p.k) legs++; });
    function add(c, one, many) { if (c) out.push([c, one, many]); }
    add(n.beam, 'beam', 'beams'); add(n.rod, 'rod', 'rods'); add(n.spring, 'spring', 'springs'); if (!EX.plates) add(n.link, 'stiff link', 'stiff links'); add(FEMS.nSolids(m), 'solid cell', 'solid cells'); add(mass, 'mass', 'masses'); add(legs, 'spring to the ground', 'springs to the ground');
    return out;
  }
  /* The mesh for the line under the picture: shells, beams, rods and solid cells, nodes, and what is solved for: the free movements and turns, or
     the free temperatures while the screen is about heat. Links, springs and masses are left to the sheet, which lists every part. */
  var meshNo = 0, meshEx = null;
  function hotNow() { return ui.mode === 'heat' || !!(ui.result && ui.result.heat); }
  function meshKey() { if (EX !== meshEx) { meshEx = EX; meshNo++; } return JSON.stringify([meshNo, CFG.sup, CFG.psup, hotNow() ? CFG.heat : 0]); }
  function meshSize() {
    var ne = EX.model.conn.length / (SHELL ? 4 : 8), list = partsOf().filter(function (q) { return /^(beam|rod|solid cell)$/.test(q[1]); }).map(function (q) { return [q[0], q[1].replace('solid ', ''), q[2].replace('solid ', '')]; }), n = 0;
    if (ne) list.unshift(SHELL ? [ne, 'shell', 'shells'] : [ne, 'cell', 'cells']);
    if (hotNow()) FEMSX.heatBC(EX, CFG).hc.fix.forEach(function (f) { if (!f) n++; }); else n = unknowns();
    return { parts: list, nodes: nn, free: n };
  }
  function syncSheet() {
    var h = '';
    $('exSName').textContent = (FEMSX.LIST.filter(function (x) { return x.id === S.id; })[0] || {}).title || '';
    $('exSSub').textContent = EX.sub + '. ' + EX.text; $('exSEls').innerHTML = FEMRef.lines(FEMSX.elements(EX));
    each('[data-lv]', function (b) { b.classList.toggle('on', +b.getAttribute('data-lv') === S.level && !(EX.opt && EX.opt.h)); });
    syncMesh();
    $('meshSInfo').textContent = countLine() + '.';
    /* the parts of an example that is made of several, each with the kind of element it is worked out in; a part with a choice shows it as buttons */
    var it = FEMSX.LIST.filter(function (x) { return x.id === S.id; })[0]; h = '';
    var nums = it && it.nums ? it.nums.filter(function (o) { return !o.when || EX.opt[o.when[0]] === o.when[1]; }) : [];
    if (nums.length) h = '<h3>' + (it.head || 'Size and load') + '</h3>' + nums.map(function (o) { return '<label class="field"><span>' + esc(o.label) + '</span><input data-num="' + o.key + '" type="number" inputmode="decimal" step="any" value="' + (+EX.opt[o.key].toPrecision(6)) + '"><span class="u">' + o.unit + '</span></label>'; }).join('');
    if (it && (it.parts || it.opts)) {
      h = (it.file ? '<h3>Shape</h3><button class="btn wide" data-file="1">Open an STL file</button>' + (EX.file ? '<p class="note">' + esc(EX.file) + '. It stays on this device and is forgotten when the page closes.</p>' : '') + h : h + '<h3>Parts</h3>');
      (it.parts || []).forEach(function (q) { h += '<div class="field part"><span>' + esc(q[0]) + '</span><b>' + esc(q[1]) + '</b></div>'; });
      (it.opts || []).forEach(function (o) {
        if (o.only && !o.only(EX.opt)) return;   // a choice that does not go with the others
        if (EX.file ? o.drawn : o.opened) return;   // the samples until a file is opened, and its unit from then on
        h += '<div class="field part"><span>' + esc(o.label) + '</span><div class="seg">';
        o.choices.forEach(function (c) { if (c[2] === 'hidden' && EX.opt[o.key] !== c[0]) return; h += '<button data-po="' + esc(o.key) + ':' + esc(c[0]) + '"' + (EX.opt[o.key] === c[0] ? ' class="on"' : '') + '>' + esc(c[1]) + '</button>'; });
        h += '</div></div>';
      });
    }
    $('partsS').innerHTML = h; $('partsS').hidden = !h;
    syncWaterS();
    h = '';
    if (matGroups().length > 1) h = matRows();
    else {
    CFG.mats.forEach(function (m, i) { if (m.t !== undefined && !m.fixed) h += '<label class="field"><span>' + esc(m.name) + ' thickness</span><input data-mat="t' + i + '" type="number" inputmode="decimal" step="any" min="0" value="' + (+(m.t * 1e3).toPrecision(6)) + '"><span class="u">mm</span></label>'; });
    var m0 = CFG.mats[0];
    h += '<label class="field"><span>Elastic modulus E</span><input data-mat="E" type="number" inputmode="decimal" step="any" min="0" value="' + (+(m0.E / 1e9).toPrecision(6)) + '"><span class="u">GPa</span></label>' +
      '<label class="field"><span>Poisson ratio</span><input data-mat="nu" type="number" inputmode="decimal" step="any" min="0" value="' + (+m0.nu.toPrecision(4)) + '"><span class="u"></span></label>' +
      '<label class="field"><span>Density (for Modes and weight)</span><input data-mat="rho" type="number" inputmode="decimal" step="any" min="0" value="' + (+(m0.rho0 !== undefined ? m0.rho0 : m0.rho).toPrecision(6)) + '"><span class="u">kg/m&sup3;</span></label>';
    }
    $('matS').innerHTML = h;
    $('bSReset').disabled = sameAsStart();
  }
  /* How a shape is meshed: the size of its cells, and, folded away, the turn that makes an edge and the limit for a badly shaped cell. What is typed waits for the button, with the size of
     the mesh it would give; the limit only marks, so it works at once. */
  function byKey(key) { return key === 'reach' ? { label: 'Reach of finer cells', unit: 'mm' } : itemNow().mesh.filter(function (o) { return o.key === key; })[0]; }
  function sizeNow() { return +(EX.shape.size * 1e3).toPrecision(3); }
  function syncMesh() {
    var it = itemNow(), box = $('meshS'); box.hidden = !(it && it.mesh && EX.shape); if (box.hidden) { box.innerHTML = ''; return; }
    function field(key, v) { var o = byKey(key); return '<label class="field"><span>' + o.label + '</span><input data-mq="' + key + '" type="number" inputmode="decimal" step="any" min="0" value="' + v + '"><span class="u">' + o.unit + '</span></label>'; }
    var open = $('meshSMore') && $('meshSMore').open, wall = !EX.shape.info; FIN = null;
    box.innerHTML = field('h', sizeNow()) + (wall ? '' : '<div class="field part"><span>Finer cells near</span><div class="seg" id="meshSNear">' + FEMSX.NEAR.map(function (q) { return '<button data-mn="' + q[0] + '">' + q[1] + '</button>'; }).join('') + '</div></div>' +
      '<div class="field part" id="meshSBy"><span>Their size</span><div class="seg"><button data-mb="2">Half</button><button data-mb="4">A quarter</button></div></div>' +
      '<div class="field part" id="meshSSpots"><span id="meshSSpotN"></span><div class="seg"><button id="bSSpot">Tap a spot</button><button id="bSSpotNo">Clear</button></div></div>') + '<p class="note" id="meshSWant" hidden></p><button class="btn wide" id="bSMesh" hidden>Mesh again</button>' +
      '<details class="mpart" id="meshSMore"' + (open ? ' open' : '') + '><summary>More mesh settings</summary>' +
      field('ang', EX.opt.ang) + '<p class="note">An edge is kept as a line of nodes where the surface turns by this much or more. Lower it to keep flat edges, raise it for a rough file.</p>' +
      (wall ? '<p class="note">Finer cells in some places are for a solid. A thin wall has cells of one size.</p>' : field('reach', reachNow()) + '<p class="note">How far the finer cells reach round the edges, holds, loads or spots. It starts at two cells, three round a spot. Cells of a quarter size fill the inner half of it.</p>') +
      field('low', EX.opt.low) + '<p class="note">1 is a cell with square corners, 0 a folded one. Worse cells are purple before you solve, with a ring where they are hidden inside.</p></details><p id="meshSLow">' + lowText() + '</p>'; if (!wall) syncFiner(); wantMesh();
  }
  function lowText() { return !MARK ? '' : (MARK.n ? grp(MARK.n) + (MARK.n === 1 ? ' cell is' : ' cells are') + ' shaped worse than ' + trim(EX.opt.low, 2) + '. The worst is ' : 'No cell is shaped worse than ' + trim(EX.opt.low, 2) + '. The worst is ') + trim(MARK.worst, 2) + '.'; }
  /* Finer cells in some places. FIN: what is picked and not meshed yet, null while it is as the mesh has it. */
  var FIN = null, SPOT = null;
  function finNow() { return FIN || EX.opt.finer; }
  function finSet(o) { FIN = Object.assign({}, finNow(), o); syncFiner(); wantMesh(); }
  function reachNow() { return +(EX.opt.finer.reach || 2 * sizeNow()).toPrecision(3); }
  /* as it would be meshed now, with what is held and loaded at this moment */
  function finWant() { var r = typed('reach'); return FEMSX.finerOf(Object.assign({}, finNow(), { reach: r === reachNow() ? EX.opt.finer.reach : r, holds: FEMSX.heldAt(CFG), loads: FEMSX.loadedAt(CFG) })); }
  function finNew(q) {   // is that another mesh than the one on show? '' no, 'moved' only what is held or loaded has changed
    var w = EX.opt.finer, same = function (k) { return JSON.stringify(q[k]) === JSON.stringify(w[k]); }; if (!q.near && !w.near) return ''; if (!same('near') || !same('by') || !same('reach') || (q.near.indexOf('s') >= 0 && !same('spot'))) return 'new';
    return (q.near.indexOf('h') >= 0 && !same('holds')) || (q.near.indexOf('l') >= 0 && !same('loads')) ? 'moved' : '';
  }
  function syncFiner() {
    var q = finNow(), n = q.spot.length; if (!$('meshSNear')) return; each('[data-mn]', function (b) { var on = q.near.indexOf(b.getAttribute('data-mn')) >= 0; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    $('meshSBy').hidden = !q.near; each('[data-mb]', function (b) { b.classList.toggle('on', +b.getAttribute('data-mb') === q.by); });
    $('meshSSpots').hidden = q.near.indexOf('s') < 0; $('meshSSpotN').textContent = n ? n + (n === 1 ? ' spot tapped' : ' spots tapped') : 'No spot tapped yet'; $('bSSpotNo').hidden = !n;
  }
  /* The next tap on the model marks a spot; the sheet comes back with it. */
  function askSpot() { closeSheets(); SPOT = {}; ['h', 'ang', 'reach'].forEach(function (k) { SPOT[k] = document.querySelector('#meshS [data-mq="' + k + '"]').value; }); toast('Tap the place on the model where the cells should be finer.', '', 8000); }
  function takeSpot(x, y) {
    var h = faceHit(x, y); if (!h) { toast('That is beside the model. Tap a place on it.', 'warn', 5000); return; }
    var q = finNow(), was = SPOT; hideToast(); syncSheet(); FIN = q; openSheet('modelS'); ['h', 'ang', 'reach'].forEach(function (k) { document.querySelector('#meshS [data-mq="' + k + '"]').value = was[k]; }); finSet({ spot: q.spot.concat([h.at.map(function (v) { return +v.toPrecision(6); })]), near: q.near.indexOf('s') < 0 ? q.near + 's' : q.near }); if ($('meshS').scrollIntoView) $('meshS').scrollIntoView({ block: 'center' });
  }
  function typed(key) { var e = document.querySelector('#meshS [data-mq="' + key + '"]'); return e ? parseFloat(e.value) : NaN; }
  function upTo(v) { var p = Math.pow(10, Math.floor(Math.log(v) / Math.LN10) - 1); return +(Math.ceil(v / p) * p).toPrecision(2); }   // two figures, never below
  function mb(v) { return v >= 1e9 ? trim(v / 1e9, 1) + ' GB' : grp(Math.max(1, +(v / 1e6).toPrecision(v < 1e7 ? 1 : 2))) + ' MB'; }
  /* what is typed and not meshed yet, or null */
  function wanted() {
    var h = typed('h'), a = typed('ang'), o = {}; if (h !== sizeNow()) o.h = h; if (a !== EX.opt.ang) o.ang = a; if (EX.shape.info) { var q = finWant(); if (finNew(q) || (q.near && typed('reach') !== reachNow())) o.finer = q; } return 'h' in o || 'ang' in o || 'finer' in o ? o : null;
  }
  function wantMesh() {
    var o = wanted(), p = $('meshSWant'), b = $('bSMesh'), q = byKey('ang'), why = '', t = ''; p.hidden = b.hidden = !o; if (!o) return;
    if ('ang' in o && !(o.ang >= q.lo && o.ang <= q.hi)) why = 'The edge angle goes from ' + q.lo + ' to ' + q.hi + ' degrees.';
    var f = o.finer || EX.opt.finer, none = !EX.shape.info ? [] : FEMSX.NEAR.filter(function (q) { return f.near.indexOf(q[0]) >= 0 && ((q[0] === 'h' && !f.holds.length) || (q[0] === 'l' && !f.loads.length) || (q[0] === 's' && !f.spot.length)); }).map(function (q) { return { h: 'No support is set yet.', l: 'No load is set in one place yet.', s: 'Tap a spot on the model first.' }[q[0]]; });
    if ('h' in o && !(o.h > 0)) why = 'Type a cell size in mm.';
    else if (o.finer && typed('reach') !== reachNow() && !(typed('reach') > 0)) why = 'Type how far the finer cells reach, in mm.';
    else if (o.finer && none.length && none.length === f.near.length) why = none.join(' ');
    else if ('h' in o || o.finer) {
      var e = FEMSX.expect(EX, ('h' in o ? o.h : sizeNow()) / 1e3, unknowns(), f), n = function (v) { return grp(+v.toPrecision(2)); };
      if (e.cells > FEMSX.MOST) why = 'About ' + n(e.cells) + ' cells, more than a phone can take. ' + (e.more && e.cells - e.more < FEMSX.MOST ? 'Take fewer finer cells, a shorter reach or a larger cell size.' : 'The least here is about ' + upTo(e.least * 1e3) + ' mm.');
      else if (o.finer && f.near && e.more === 0 && !('h' in o)) why = f.near === 'e' ? 'This shape has no edges to make finer.' : 'No cell lies there. Take a longer reach.';
      else t = (none.length ? none.join(' ') + ' ' : o.finer && finNew(o.finer) === 'moved' ? 'What is held or loaded has changed since this mesh was made. ' : '') + 'About ' + n(e.cells) + ' cells and ' + n(e.unknowns) + ' unknowns. Solve takes about ' + mb(e.solve) + ' and Modes ' + mb(e.modes) + (e.modes > 1.2e9 ? ', which is more than the app allows.' : e.modes > 6e8 ? ', which a phone may refuse.' : '.');
    }
    p.textContent = why || t; p.hidden = !(why || t); p.className = why ? 'note warn' : 'note'; b.disabled = !!why;
  }
  function meshAgain() {
    var o = wanted(), way = resultKind(); if (!o || $('bSMesh').disabled) return;
    FIN = null; meshing(S.id, function () { setNums(o); save(); sync(); syncSheet(); draw(); if (o.h && !EX.opt.h) return; again(way); });
  }
  function setLow(v, box) {
    var q = byKey('low'); if (!(v >= q.lo && v <= q.hi)) { toast(q.label + ': between ' + q.lo + ' and ' + q.hi + '.', 'warn', 5000); box.value = EX.opt.low; return; }
    EX.opt.low = v; S.opt[S.id] = Object.assign({}, EX.opt); markLow(); $('meshSLow').textContent = lowText(); save(); draw();
  }
  /* The materials of the example, those of one part that start alike together: the walls of a hull share one steel, the layers of a blade are each their own.
     With one such group a value typed is that of every material; with more, each group has boxes of its own. */
  function matGroups() {
    var out = [], by = {};
    EX.mats.forEach(function (m, i) { var k = [m.part || '', m.E, m.nu, m.rho0 !== undefined ? m.rho0 : m.rho].join('|'); if (!by[k]) out.push(by[k] = { part: m.part || '', ix: [] }); by[k].ix.push(i); });
    return out;
  }
  function groupOf(i) { return matGroups().filter(function (g) { return g.ix.indexOf(i) >= 0; })[0]; }
  function matRows() {
    var h = '', part = null;
    function box(key, label, v) { return '<label><span>' + label + '</span><input data-mat="' + key + '" type="number" inputmode="decimal" step="any" min="0" value="' + v + '"></label>'; }
    matGroups().forEach(function (g, gi) {
      var i = g.ix[0], m = CFG.mats[i], many = g.ix.filter(function (j) { return CFG.mats[j].t !== undefined && !CFG.mats[j].fixed; });
      if (g.part !== part) { h += (part ? '</details>' : '') + (g.part ? '<details class="mpart"' + (gi ? '' : ' open') + '><summary>' + esc(g.part) + '</summary>' : ''); part = g.part; if (EX.model.lam && !gi) h += '<p class="note">E of a layer is its stiffness along the blade; its other stiffnesses keep their share of it. A thickness is the largest the layer has, and the rest of it follows in proportion.</p>'; }
      h += '<div class="mat"><b>' + g.ix.map(function (j) { return esc(CFG.mats[j].name); }).join(', ') + '</b>';
      if (g.ix.length > 1) many.forEach(function (j) { h += '<div class="wide">' + box('t' + j, esc(CFG.mats[j].name) + ', mm', +(CFG.mats[j].t * 1e3).toPrecision(6)) + '</div>'; });
      h += '<div class="boxes">' + (many.length && g.ix.length === 1 ? box('t' + many[0], 'Thick, mm', +(CFG.mats[many[0]].t * 1e3).toPrecision(6)) : many.length ? '' : '<label><span>Thick</span><i>as drawn</i></label>') +
        box('E' + i, 'E, GPa', +(m.E / 1e9).toPrecision(6)) + box('nu' + i, 'Poisson', +m.nu.toPrecision(4)) + box('rho' + i, 'kg/m&sup3;', +(m.rho0 !== undefined ? m.rho0 : m.rho).toPrecision(6)) + '</div></div>';
    });
    return h + (part ? '</details>' : '');
  }
  function syncInfo() { $('meshSInfo').textContent = countLine() + '.'; $('bSReset').disabled = sameAsStart(); }
  /* the water of a floater: its draft, keel to waterline, and the ballast that lets it float there */
  function syncWaterS() {
    var W = EX.water; $('waterS').hidden = !W; if (!W) return;
    var d = CFG.draft, b = W.ballastAt(d);
    $('inSDraft').value = +d.toPrecision(6);
    $('waterSLine').textContent = 'The ballast that lets it float at this draft: ' + grp(Math.round(b / 1000)) + ' t. The draft goes from ' + trim(W.range[0], 2) + ' to ' + trim(W.range[1], 2) + ' m, so that the waterline stays on the columns and their water springs keep their stiffness. The draft changes the ballast, and with it the own weight, the push of the water and the vibration modes. In this model it does not change the drift and tilt under a push.';
  }
  function setDraft(val, box) {
    var W = EX.water, v = parseFloat(val);
    if (!W) return;
    if (!isFinite(v) || v < W.range[0] || v > W.range[1]) { toast('The draft goes from ' + trim(W.range[0], 2) + ' to ' + trim(W.range[1], 2) + ' m, so that the waterline stays on the columns.', 'warn', 5000); if (box) box.value = +CFG.draft.toPrecision(6); return; }
    CFG.draft = v;
    var was = ui.mode === 'result' && !!ui.result, hot = was && !!ui.result.heat;
    changed(2); syncInfo(); syncWaterS(); if (was) solve(hot ? { heat: 1 } : undefined);
  }
  function setMat(key, val, box) {
    var v = parseFloat(val), ok = false, own = /^(E|nu|rho)(\d+)$/.exec(key), m0 = CFG.mats[own ? +own[2] : 0], set = CFG.mats, cur, msg = 'That value is outside what this model can use.';
    if (own) { key = own[1]; set = groupOf(+own[2]).ix.map(function (i) { return CFG.mats[i]; }); }   // the boxes of one group of materials
    if (key.charAt(0) === 't') {
      var m = CFG.mats[+key.slice(1)], top = tMax(EX) * 1e3; cur = m ? +(m.t * 1e3).toPrecision(6) : '';
      if (m && isFinite(v) && v >= 0.1 && v <= top) { m.t = v / 1e3; ok = true; } else msg = 'The thickness must be between 0.1 and ' + grp(top) + ' mm here. Thicker than that, it is a solid and not a shell.';
    }
    else if (key === 'E') { cur = +(m0.E / 1e9).toPrecision(6); if (isFinite(v) && v >= 0.001 && v <= 10000) { set.forEach(function (q) { q.E = v * 1e9; }); ok = true; } }
    else if (key === 'nu') { cur = +m0.nu.toPrecision(4); msg = 'The Poisson ratio must be between 0 and 0.49.'; if (isFinite(v) && v >= 0 && v <= 0.49) { set.forEach(function (q) { q.nu = v; }); ok = true; } }
    /* a material that keeps rho0 (the density typed) carries a little more or less where its mesh needs it to weigh what is drawn: it keeps that share */
    else if (key === 'rho') { cur = +(m0.rho0 !== undefined ? m0.rho0 : m0.rho).toPrecision(6); if (isFinite(v) && v >= 1 && v <= 1e5) { set.forEach(function (q) { if (q.rho0 !== undefined) { q.rho *= v / q.rho0; q.rho0 = v; } else q.rho = v; }); ok = true; } }
    if (!ok) { toast(msg, 'warn', 5000); if (box) box.value = cur; return; }   // the box goes back to the value in use
    var way = resultKind();
    changed(2); syncInfo(); again(way);
  }
  function where(n) { var X = EX.model.X; if (!(n >= 0)) return 'no single point'; return 'x ' + f3(X[3 * n]) + ', y ' + f3(X[3 * n + 1]) + ', z ' + f3(X[3 * n + 2]) + ' m'; }
  /* A largest stress that is not one to judge by, in a few words beside the number and in full in the details. */
  function peakAt(r) { var p = r.peak; return !p ? '' : p.good < 0.3 ? ' in a sharp cell' : p.hold ? ' beside a rigid hold' : ''; }
  function peakText(r) {
    var p = r.peak; if (!p || !peakAt(r)) return '';
    return '<p>' + (p.good < 0.3 ? 'That point belongs to a badly shaped cell (' + p.good.toFixed(2) + ', where 1 has all its corners square), so the stress there may not be real. ' : '') +
      (p.hold ? 'That point is at or beside a rigid hold. A real support gives a little and this one does not, so the stress at its edge grows as the mesh gets finer and has no final value. ' : '') +
      (p.offAt >= 0 ? 'Away from there the largest is <b>' + fmtR(p.off, 's') + '</b>, at ' + where(p.offAt) + ': take that as the one to judge by.' : '') + '</p>';
  }
  var LIMITS = '<h3>What this can and cannot show</h3><p>It is a linear elastic calculation with small movements. It shows how the load spreads, where the structure moves and where the stress gathers, and how that changes with thickness, supports and mesh.</p>' +
    '<p>It does not show buckling, yielding, cracks or fatigue, and a thin plate that sags more than its thickness is stiffer in reality. The colours are stresses smoothed from the element centres, so a sharp peak is rounded off, and the peak at a built-in edge or a sharp corner keeps rising as the mesh gets finer. Use it to learn and to compare, not to approve a design.</p>';
  /* What the beams, rods, springs, links and masses of the model carry in this result. */
  /* a floater in a sea: the largest stress of its stiffeners and of its plates beside the yield strength, and in the details beside what rules allow */
  function seaLine(r) { var t = FEMSX.barTop(EX, r); return 'Stiffeners ' + fmtR(t, 's') + ', plates ' + fmtR(r.maxVm, 's') + ', yield ' + fmtR(EX.sea.limits[0][1] * 1e6, 's'); }
  function seaDetails(r) {
    var q = EX.sea, t = FEMSX.barTop(EX, r), top = Math.max(t, r.maxVm), fine = S.level === 2, h = '<h3>' + esc(q.name) + '</h3>', as = CFG.mats.every(function (m, j) { return ['E', 'nu', 't', 'rho'].every(function (k) { return m[k] === EX.mats[j][k]; }); }) && CFG.loads.every(function (l) { return !l.v; }) && !pts().length && !psups().length && !Object.keys(CFG.sup).length && !!CFG.g === q.nrel;
    h += '<table><tr><th></th><th>This mesh</th><th>Worked out on Fine</th></tr><tr><td>Stiffeners, struts and face plates</td><td>' + fmtR(t, 's') + '</td><td>' + fmtR(q.stiff * 1e6, 's') + '</td></tr><tr><td>Plates</td><td>' + fmtR(r.maxVm, 's') + '</td><td>' + fmtR(q.plate * 1e6, 's') + '</td></tr></table>';
    if (!as) h += '<p>Something was changed here, in the parts, the loads or the supports, so the two columns are not the same case.</p>';
    if (q.nrel) h += '<table><tr><th>What it is held against</th><th>Allowed</th><th>Largest</th></tr>' + q.limits.map(function (l) { return '<tr><td>' + l[0] + '</td><td>' + fmtR(l[1] * 1e6, 's') + '</td><td>' + (top > l[1] * 1e6 ? 'above' : 'below') + '</td></tr>'; }).join('') + '</table><p>The factors are those of the ABS rules for single point moorings (3-2-2/7). Which of them holds for a sea is for the one who designs: the design table of IEC 61400-3 puts these seas in one class, so the lowest is the one to meet. ' + (fine ? '' : 'This mesh is too coarse to judge by: read stresses on Fine. ') + '</p>';
    h += '<p>At this moment the hull has moved ' + f3(Math.hypot(q.x[0], q.x[1])) + ' m sideways' + (q.nrel ? ' from its place in the wind' : '') + ' and ' + f3(Math.abs(q.x[2])) + ' m ' + (q.x[2] < 0 ? 'down' : 'up') + ', and leans ' + f3(Math.hypot(q.x[3], q.x[4]) * 180 / Math.PI) + '\u00b0. That was worked out beforehand and is not in the largest movement above, which is how the steel gives and what the soft springs of the water take up.</p>';
    return h;
  }
  function partsDetails(r) {
    var m = EX.model, sv = skinVm(r), h = '<h3>' + (FEMS.nSolids(m) && !(m.lines || []).some(function (l) { return l.kind === 'beam' || l.kind === 'rod'; }) ? 'Solid cells and links' : 'Beams and other parts') + '</h3><table><tr><th></th><th>Largest</th></tr>', top = { beam: null, rod: null, spring: null }, i;
    function kn(v) { return f3(v / 1e3) + ' kN'; }
    r.parts.lines.forEach(function (f, j) { var k = m.lines[j].kind; if (top[k] !== undefined && (top[k] === null || Math.abs(f.N) > Math.abs(top[k]))) top[k] = f.N; });
    function sign(v) { return Math.abs(v) < 1e-9 ? '' : v > 0 ? ' pull' : ' push'; }
    if (sv.topAt >= 0) h += '<tr><td>Stress in a beam or rod (von Mises)</td><td>' + fmtR(sv.top, 's') + '</td></tr>';
    if (sv.sAt >= 0) h += '<tr><td>Stress in the solid cells (von Mises)</td><td>' + fmtR(sv.sTop, 's') + '</td></tr>';
    if (top.beam !== null) h += '<tr><td>Force along a beam</td><td>' + kn(Math.abs(top.beam)) + sign(top.beam) + '</td></tr>';
    if (top.rod !== null) h += '<tr><td>Force in a rod</td><td>' + kn(Math.abs(top.rod)) + sign(top.rod) + '</td></tr>';
    if (top.spring !== null) h += '<tr><td>Force in a spring</td><td>' + kn(Math.abs(top.spring)) + sign(top.spring) + '</td></tr>';
    if (r.parts.joint) { var jf = r.parts.joint; h += '<tr><td>Force through the joint</td><td>' + kn(Math.hypot(jf.f[0], jf.f[1], jf.f[2])) + '</td></tr><tr><td>Moment through the joint</td><td>' + f3(Math.hypot(jf.m[0], jf.m[1], jf.m[2]) / 1e3) + ' kN·m</td></tr>'; }
    var ground = 0; r.parts.points.forEach(function (p) { if (p.f) ground = Math.max(ground, Math.hypot(p.f[0], p.f[1], p.f[2])); });
    if (ground > 0) h += '<tr><td>Force in a spring to the ground</td><td>' + kn(ground) + '</td></tr>';
    var nSol = FEMS.nSolids(m), nBeam = (m.lines || []).some(function (l) { return l.kind === 'beam' || l.kind === 'rod'; });
    h += '</table><p>' + (nBeam ? 'A beam is drawn as the tube or box it stands for, and is worked out as a line with that section: its colour is the stress along its wall from pull, bending, shear and twisting. ' : '') + (nSol ? 'The solid cells are worked out together with the plates in one model. Their stresses are brought from the cell centres to the nodes, as in the solid examples. A solid cell moves its nodes and does not turn them, so where a plate meets the cells stiff links tie its edge to the cells beside it. ' : '') + 'A stiff link holds two nodes as one rigid piece' + (nBeam ? ', a joint is a ring of such links.' : '.');
    var masses = (m.points || []).filter(function (p) { return p.m > 0 && !p.inside; }), ballast = 0, nBal = 0;
    (m.points || []).forEach(function (p) { if (p.m > 0 && p.of) h += ' A mass of ' + f3(p.m / 1e3) + ' t stands for ' + esc(p.of) + ' and is not drawn.'; else if (p.m > 0 && p.inside) { ballast += p.m; nBal++; } });   // inside the hull, not drawn
    if (nBal) h += ' The ballast inside the hull, ' + grp(ballast / 1e3) + ' t in all, sits on ' + grp(nBal) + ' nodes and is not drawn.';
    if (masses.length) h += ' The dark block is a mass of ' + masses.map(function (p) { return f3(p.m / 1e3) + ' t'; }).join(', ') + ': it weighs under own weight and swings in the vibration modes.';
    return h + '</p>';
  }
  function details() {
    var r = ui.result, h = '', c = r.checks || [];
    if (r.heat) { $('detSTitle').textContent = EX.title; $('detSBody').innerHTML = window.FEMHeatUI ? window.FEMHeatUI.details(r) : ''; return; }
    if (window.FEMMLUI && window.FEMMLUI.on()) { h = window.FEMMLUI.details(r); if (r.ml) { $('detSTitle').textContent = EX.title; $('detSBody').innerHTML = h + LIMITS; return; } }   // the trained model beside the solver
    if (r.timeNote) h += '<p class="warn">' + r.timeNote + '</p>';
    warnings().forEach(function (w) { h += '<p class="warn">' + w + '</p>'; });
    var su = resUnit('s'), sk = FEMRange.factor('s', su);
    h += '<p>Largest movement</p><div class="big">' + fmtR(r.maxU, 'u') + '</div><p>at ' + where(r.maxUAt) + '. The picture shows it ×' + trim(ui.scale, 2) + ' larger than life.</p>';
    /* a model of beams or of solid cells alone has no plate to speak of: its largest stress is the beams' or the cells' */
    var noPlate = SHELL && !EX.model.conn.length, sv0 = noPlate && !(r.maxVmAt >= 0) ? skinVm(r) : null;
    h += '<p>Largest stress (von Mises)</p><div class="big">' + fmtR(sv0 ? sv0.top : r.maxVm, 's') + '</div><p>' + (sv0 ? 'in the wall of a beam, where the picture is reddest' : 'at ' + where(r.maxVmAt) + (noPlate ? ', in the solid cells' : SHELL ? EX.model.lam ? ', the largest of the two faces of a plate and, in the blades, of the three layers shown' : ', the worse of the two faces of the plate' : '')) + '. Tap a point of the picture to read its values.</p>' + peakText(r) + (r.maxVmSharp ? '<p>That point is at or right next to a corner of the mesh where a plate runs out to a sharp point, as where the side of a pontoon touches the round wall of its column. The stress there has no finite answer: it grows as the mesh gets finer, so take the stress a little way off that point as the one to judge by.</p>' : '');
    if (!noPlate) {
    h += '<h3>Stress components</h3><table><tr><th>' + su + '</th><th>Lowest</th><th>Highest</th></tr>';
    FS.forEach(function (f) {
      if (!f.signed) return;
      var z = r.field.zero(f.id), q = z ? null : r.field.get(f.id, S.face);
      h += '<tr' + (f.id === S.field ? ' class="cur"' : '') + '><td>' + f.name + '</td><td>' + (q ? FEMRange.num(q.lo * sk) : '0') + '</td><td>' + (q ? FEMRange.num(q.hi * sk) : 'cannot arise') + '</td></tr>';
    });
    h += '</table><p>&sigma; is a normal stress, plus in tension, and &tau; a shear stress, both in the x, y and z axes of the picture. &sigma;1 and &sigma;3 are the largest and smallest principal stresses' +
      (SHELL ? '. For a plate or shell they are given on its ' + faceName() + ' (pick the face beside the list), and the principal stresses are the two in the surface: a thin wall carries no stress square to its faces, which is also why some components cannot arise in a flat plate.' : ', the normal stresses on the faces that carry no shear.') + '</p>';
    }
    if (r.th) h += '<h3>Temperatures as a load</h3><p>' + (r.th.given ? 'The temperatures of one instant of the run in time, ' + f3(r.th.lo) + ' to ' + f3(r.th.hi) + ' \u00b0C,' : r.th.even ? 'One temperature everywhere, ' + f3(r.th.lo) + ' \u00b0C,' : 'The temperatures at rest, ' + f3(r.th.lo) + ' to ' + f3(r.th.hi) + ' \u00b0C,') +
      ' act as a load beside the loads you set. Every part tries to grow by its expansion per degree times its temperature above ' + f3(r.th.t0) + ' \u00b0C, at which the structure is free of stress. Where the supports or the material beside it stop that growth, stress arises. The stresses shown are those: the free growth itself is taken off.' +
      (SHELL ? ' A plate or shell has one temperature through its thickness here, so it stretches and does not bend from a hot face and a cold one.' : '') + (r.th.given ? '' : ' Heat, in the View row, turns the temperatures off as a load.') + ' The formulas: ' + FEMRef.link('thermal') + '.</p>';
    if (r.timeNote) { $('detSTitle').textContent = EX.title; $('detSBody').innerHTML = h + '<p>This is one instant of a run in time. The check against theory and the balance of loads and supports belong to the resting answer: close the run to see them.</p>' + FEMRef.lines(FEMSX.elements(EX).concat({ part: 'The run in time', kind: 'Newmark\u2019s method with Rayleigh damping', refs: ['newmark'] })) + LIMITS; return; }
    if (EX.sea) h += seaDetails(r) + '<p>' + esc(EX.text) + '</p><p>The formulas of the sea and of the springs it stands on: ' + FEMRef.link('seas') + ', ' + FEMRef.link('float') + '</p>'; else h += '<h3>Check against theory</h3>';
    if (EX.sea) { /* no textbook value for a sea */ }
    else if (c.length) {
      h += '<table><tr><th></th><th>This model</th><th>Theory</th><th>Diff.</th></tr>';
      c.forEach(function (q) { var k = q.unit === 'mm' ? 1e3 : q.unit === 'MPa' ? 1e-6 : q.unit === 'kNm/m' || q.unit === 'kNm' ? 1e-3 : 1, un = q.unit === 'kNm/m' ? 'kN·m/m' : q.unit === 'kNm' ? 'kN·m' : q.unit; h += '<tr><td>' + esc(q.label) + '</td><td>' + f3(q.fe * k) + ' ' + un + '</td><td>' + f3(q.ref * k) + ' ' + un + '</td><td>' + (q.diff >= 0 ? '+' : '&minus;') + Math.abs(q.diff * 100).toFixed(1) + '%</td></tr>'; });
      h += '</table><p>' + esc(EX.text) + '</p>' + (FEMSX.AGAINST[EX.id] ? '<p>The formulas of this check: ' + FEMRef.link(FEMSX.AGAINST[EX.id]) + '</p>' : '');
    } else if (r.th) h += '<p>The temperatures are part of the load, so there is no textbook value to compare with here.</p>';
    else h += '<p>The set-up differs from the starting one (supports, loads, weight, thickness or material), so there is no textbook value to compare with. Back to the starting set-up in Parameters brings it back.</p>';
    if (SK && r.parts) h += partsDetails(r);
    h += '<h3>Loads and supports in balance</h3><table><tr><th>Direction</th><th>Load kN</th><th>Carried by supports kN</th></tr>';
    for (var i = 0; i < 3; i++) h += '<tr><td>' + AX[i] + '</td><td>' + f3(r.load[i] / 1e3) + '</td><td>' + f3(-r.react[i] / 1e3) + '</td></tr>';
    h += '</table>';
    if (CFG.loads.some(function (l) { return l.k === 'q' && l.v; })) {   // a torque has no net force, so its balance is shown as moments
      var X = EX.model.X, ML = [0, 0, 0], MR = [0, 0, 0], n, a, b2;
      for (n = 0; n < nn; n++) for (a = 0; a < 3; a++) {
        var j = (a + 1) % 3, k2 = (a + 2) % 3, o = n * ND;
        ML[a] += X[3 * n + j] * r.F[o + k2] - X[3 * n + k2] * r.F[o + j] + (SHELL ? r.F[o + 3 + a] : 0);
        MR[a] += X[3 * n + j] * r.R[o + k2] - X[3 * n + k2] * r.R[o + j] + (SHELL ? r.R[o + 3 + a] : 0);
      }
      h += '<table><tr><th>About</th><th>Moment of the loads kN·m</th><th>Carried by supports kN·m</th></tr>';
      for (b2 = 0; b2 < 3; b2++) h += '<tr><td>' + AX[b2] + '</td><td>' + f3(ML[b2] / 1e3) + '</td><td>' + f3(-MR[b2] / 1e3) + '</td></tr>';
      h += '</table><p>Moments are taken about the origin of the axes.</p>';
    }
    if (CFG.g) h += '<p>Own weight is a load here: density × thickness or volume × 9.81 m/s².</p>';
    h += '<h3>The calculation</h3><p>' + countLine() + ', solved in ' + grp(r.ms) + ' ms on this device. ' + (SHELL ? 'Each node moves three ways and turns three ways. The element bends, shears and stretches (MITC4 with extra in-plane shapes).' : EX.model.mid && !EX.plates ? 'Each node moves three ways. The cells with eight nodes have extra bending shapes inside; wedges, pyramids and tetrahedra have a node in the middle of every side, and so has a cell with eight nodes on the sides it shares with them, so all of them bend without locking and hang together everywhere. The stresses are evened out over the cells round each node.' : EX.model.mat.some(function (m) { return m.wall; }) ? 'Each node moves three ways. The element is made for thin walls, one layer through each: its shear across the wall and its strain through the wall are taken at chosen points and eight strains of its own are added, so it bends and curves as a shell does.' : 'Each node moves three ways. The element has extra bending shapes inside, so one layer of bricks can bend without locking.') + '</p>' + FEMRef.lines(FEMSX.elements(EX));
    $('detSTitle').textContent = EX.title; $('detSBody').innerHTML = h + LIMITS;
  }
  function modeDetails() {
    var m = ui.modes, h = '', refs = m.refs;
    h += '<p>' + (m.list.length) + ' vibration modes with the supports as they are set. The loads play no part. ' + FEMCount.WHERE + (m.nRigid ? ' ' + m.nRigid + (m.nRigid === 1 ? ' more way to move without bending was left out' : ' more ways to move without bending were left out') + ', because the model is not fully held.' : '') + (EX.regions.some(function (q) { return CFG.sup[q.name] === 'sym'; }) ? ' A side held as a symmetry plane lets through only the modes that mirror across it, so the whole structure has more modes than this list.' : '') + (m.converged ? '' : ' The last modes had not fully settled when the work limit was reached, so treat them as rough.') + '</p>';
    h += '<table><tr><th>Mode</th><th>Frequency Hz</th>' + (refs ? '<th>Theory Hz</th><th>Diff.</th>' : '') + '<th>Peak 1/&radic;kg</th><th>Modal mass</th></tr>';
    m.list.forEach(function (q, i) {
      var d = refs && refs[i] ? (q.f - refs[i]) / refs[i] : 0;
      h += '<tr class="pick' + (i === ui.modeIx ? ' cur' : '') + '" data-mode="' + i + '"><td>' + (i + 1) + '</td><td>' + f3(q.f) + '</td>' + (refs ? '<td>' + (refs[i] ? f3(refs[i]) : '') + '</td><td>' + (refs[i] ? (d >= 0 ? '+' : '&minus;') + Math.abs(d * 100).toFixed(1) + '%' : '') + '</td>' : '') + '<td>' + fPk(q.peak) + '</td><td>' + fPk(100 * q.mgen / m.mass) + ' %</td></tr>';
    });
    h += '</table><p><b>Peak</b> is the largest movement of the mode shape once it is scaled to unit modal mass (&phi;&#7488;M&phi; = 1), the scaling FE programs usually report. The color bar runs from 0 to this value. <b>Modal mass</b> is 1/peak&sup2;, the mass that moves with the shape when its largest movement is 1, given as a share of the total mass. A mode has no size of its own, so neither value is a deflection.</p><p>Tap a row to see that mode. Total mass ' + grp(m.mass) + ' kg, from the density and the ' + (SHELL ? 'thickness' : 'volume') + '. The modes are dry: water in or around the structure is not counted, and it would lower the frequencies.</p>';
    h += '<p>The higher the mode, the shorter the waves it bends in and the finer the mesh it needs. Compare the last ones with those of the Fine mesh.</p>' + FEMRef.lines([{ part: 'The modes', kind: 'consistent mass and subspace iteration', refs: ['modes', 'mass'] }]);
    $('detSTitle').textContent = 'Vibration modes'; $('detSBody').innerHTML = h + LIMITS;
  }

  var ICON = {
    view: '<svg viewBox="0 0 24 24"><path d="M12 3 4 7.5v9L12 21l8-4.5v-9z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/></svg>',
    support: '<svg viewBox="0 0 24 24"><path d="M12 5l6 10H6z"/><path d="M4 19h16"/></svg>',
    load: '<svg viewBox="0 0 24 24"><path d="M12 3v14"/><path d="m6 12 6 6 6-6"/><path d="M5 21h14"/></svg>',
    select: '<svg viewBox="0 0 24 24"><path d="M4 4h3M11 4h2M4 4v3M4 11v2M4 17v3h3"/><path d="M10 10l10 3.5-4.2 1.6L14 19.5z"/></svg>',
    erase: '<svg viewBox="0 0 24 24"><path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/></svg>',
    modes: '<svg viewBox="0 0 24 24"><path d="M2 12c2.5-8 5-8 7.5 0s5 8 7.5 0 3.5-5 5-3"/></svg>',
    solve: '<svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z"/></svg>',
    fit: '<svg viewBox="0 0 24 24"><path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4"/></svg>',
    menu: '<svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></svg>'
  };
  /* the 2D menu's own examples, so that every menu offers the same list */
  function selRow(way) {
    return '<div class="seg selF" role="group" aria-label="What to select"><button data-sf="n">Node</button><button data-sf="e">Edge</button><button data-sf="f">Face</button></div>' +
      (way ? '<div class="seg" role="group" aria-label="How to select"><button data-sw="tap">Tap</button><button data-sw="box">Box</button></div>' : '') +
      '<span class="selC hint"></span><button class="chip selClr">Clear selection</button>';
  }
  function vecRow(id, pre) { return '<div id="' + id + '" class="crow" hidden><span class="hint" id="' + pre + 'Lbl">Direction</span>' + AX.map(function (a, i) { return '<label class="val vec"><span>' + a.toLowerCase() + '</span><input id="' + pre + i + '" type="number" inputmode="decimal" step="any" aria-label="Direction vector ' + a + '"></label>'; }).join('') + '<span class="hint" id="' + pre + 'Comp"></span></div>'; }
  /* the examples in the order the menus show them: the floater and the turbine on it first, then the rest as built */
  function listed() { var first = ['hull', 'inside', 'column', 'turbine'], L = FEMSX.LIST; return first.map(function (id) { return L.filter(function (x) { return x.id === id; })[0]; }).filter(Boolean).concat(L.filter(function (x) { return first.indexOf(x.id) < 0; })); }
  function add(parent, html, before) { var t = document.createElement('div'); t.innerHTML = html; var out = []; while (t.firstChild) { out.push(t.firstChild); parent.insertBefore(t.firstChild, before || null); } return out; }
  function mount() {
    var app = $('app'), top = $('top');
    stage = $('stage');
    add(top, '<button id="bSFit" class="ib" aria-label="Fit the model to the screen">' + ICON.fit + '</button><button id="bSMenu" class="ib" aria-label="How to use, examples and reference" aria-controls="menu" aria-expanded="false">' + ICON.menu + '</button>', $('bUndo'));
    add(stage, '<canvas id="cvS" role="img" aria-label="3D view of the example. Drag to turn, two fingers to move and zoom, tap a named edge or face to pick it."></canvas><canvas id="ovS" aria-hidden="true"></canvas>', $('toast'));
    add(document.body, '<div id="toastS" role="status" aria-live="polite" hidden></div>');
    var dirs = ''; [0, 1, 2].forEach(function (a) { dirs += '<button class="chip" data-ds="' + a + '+" aria-label="Along plus ' + AX[a] + '">+' + AX[a] + '</button><button class="chip" data-ds="' + a + '-" aria-label="Along minus ' + AX[a] + '">&minus;' + AX[a] + '</button>'; });
    add(app, '<section id="optsS">' +
      '<div id="oSView" class="orow"><span class="hint" id="hSView">Drag to turn. Two fingers to move and zoom.</span><button id="tSMesh" class="chip">Mesh</button><button id="tSClip" class="chip" aria-label="Section: cut the model open with a plane">Section</button><button id="bSHeat" class="chip" aria-label="Heat: temperatures, and their stresses">Heat</button><button id="bSParams" class="chip">Parameters</button></div>' +
      '<div id="clipS" class="crow" hidden><div class="seg" role="group" aria-label="The plane cuts across this axis"><button data-cs="0">X</button><button data-cs="1">Y</button><button data-cs="2">Z</button></div>' +
      '<button id="bSFlip" class="chip" aria-label="Show the other side of the cut">Flip</button>' +
      '<div class="cpos"><button id="bSClipDn" class="cstep">&#8722;</button><input id="clipSPos" type="range" aria-label="Where the section plane sits"><button id="bSClipUp" class="cstep">+</button></div></div>' +
      '<div id="oSSelect" class="orow" hidden>' + selRow(true) + '</div>' +
      '<div id="oSSupport" class="orow" hidden><div class="seg" role="group" aria-label="What to hold"><button data-pk="part">Named part</button><button data-pk="sel">Selection</button></div>' + selRow(false) + '<div class="btnsS" id="psupBtns" hidden></div><span class="hint" id="hSSup">Tap a named edge or face to choose how it is held.</span><span class="resmax" id="selSSup" hidden></span><div class="btnsS" id="supSBtns" hidden></div></div>' +
      '<div id="oSLoad" class="orow" hidden><div class="seg" id="pkS" role="group" aria-label="What to load"><button data-pk="part">Named part</button><button data-pk="sel">Selection</button></div><span class="hint" id="hSLoad">Tap a named edge or face to put a load on it.</span><span class="resmax" id="selSLoad" hidden></span><div class="seg" id="kindS" hidden></div>' +
      '<label class="val" id="valSWrap" hidden><input id="loadSVal" type="number" inputmode="decimal" step="any" min="0" aria-label="Load value"><span id="loadSUnit"></span></label>' +
      '<div class="dirs" id="dirsS" hidden>' + dirs + '<button class="chip" data-ds="vec" aria-label="Along a vector you type">Vector</button></div>' + vecRow('vecS', 'vs') +
      selRow(false) + '<div class="seg" id="kindP" hidden></div>' +
      '<label class="val" id="valPWrap" hidden><input id="pickSVal" type="number" inputmode="decimal" step="any" min="0" aria-label="Load value"><span id="pickSUnit"></span></label>' +
      '<div class="dirs" id="dirsP" hidden><button class="chip" data-pd="n" aria-label="At right angles to the face">Normal</button><button class="chip" id="bPFlip" aria-label="Push from the other side">Other side</button><button class="chip" data-pd="w" aria-label="Wind: pushes only on the faces that look into it">Wind</button>' + dirs.replace(/data-ds=/g, 'data-pd=') + '<button class="chip" data-pd="vec" aria-label="Along a vector you type">Vector</button></div>' + vecRow('vecP', 'pv') +
      '<div id="windP" class="crow" hidden><label class="val"><span class="hint">Wind speed</span><input id="windV" type="number" inputmode="decimal" step="any" min="0" aria-label="Wind speed"><span>m/s</span></label><span class="hint">p = ½ · 1.225 · V&sup2;</span></div>' +
      '<button id="tSGrav" class="chip">Own weight</button></div>' +
      '<div id="oSErase" class="orow" hidden>' +
      '<div class="seg" role="group" aria-label="How to erase"><button data-sew="tap">Tap</button><button data-sew="box">Box</button></div>' +
      '<div class="seg" role="group" aria-label="What to remove"><button data-srw="load">Loads</button><button data-srw="sup">Supports</button><button data-srw="both">Both</button></div>' +
      '<span class="hint" id="sEraseHint">Tap a named edge or face to remove its load or support.</span>' +
      '<button id="bSRmSel" class="chip" hidden>On the selection</button><button id="bSRm" class="chip danger" hidden></button><button id="bSRmNo" class="chip" hidden>Cancel</button><button id="bSNoGrav" class="chip" hidden>Remove own weight</button><button id="bSClearAll" class="chip danger">Clear all</button></div>' +
      '<div id="oSResult" class="orow" hidden><span class="resmax" id="resSMax"></span><button id="bSPeak" class="chip" aria-pressed="false" hidden>Peak</button><select id="resSField" class="rfield" aria-label="Result to show">' +
      FS.map(function (f) { return '<option value="' + f.id + '">' + f.menu + '</option>'; }).join('') + '</select>' +
      '<div class="seg" id="faceS" role="group" aria-label="Face of the plate" hidden>' + FACES.map(function (q) { return '<button data-face="' + q[0] + '">' + q[1] + '</button>'; }).join('') + '</div>' +
      '<div class="stepper"><button id="bSScaleDown" aria-label="Smaller deformation">&#8722;</button><span id="resSScale"></span><button id="bSScaleUp" aria-label="Larger deformation">+</button></div>' +
      '<button id="bSReplay" class="chip">Replay</button><button id="rgSRangeBtn" class="chip" hidden>Range</button><button id="bSDetails" class="chip">Details</button><button class="chip" data-par>Parameters</button></div>' + FEMRange.rowHtml('rgS') +
      '<div id="oSModes" class="orow" hidden><div class="stepper"><button id="bSModePrev" aria-label="Previous mode">&#8249;</button><span id="resSMode" class="wS"></span><button id="bSModeNext" aria-label="Next mode">&#8250;</button></div>' +
      '<div class="stepper"><button id="bSAmpDown" aria-label="Smaller swing">&#8722;</button><span id="resSAmp"></span><button id="bSAmpUp" aria-label="Larger swing">+</button></div><button id="bSPlay" class="chip">Pause</button><button id="bSModeList" class="chip">Details</button>' + FEMCount.row('s') + '<button class="chip" data-par>Parameters</button></div>' +
      '</section><nav id="toolsS">' +
      '<button data-ms="view">' + ICON.view + '<span>View</span></button><button data-ms="select">' + ICON.select + '<span>Select</span></button><button data-ms="support">' + ICON.support + '<span>Support</span></button><button data-ms="load">' + ICON.load + '<span>Load</span></button><button data-ms="erase">' + ICON.erase + '<span>Erase</span></button>' +
      '<button id="bSSolve">' + ICON.solve + '<span>Solve</span></button><button id="bSModes">' + ICON.modes + '<span>Modes</span></button></nav>');
    /* Parameters: the values of the example on the screen. The examples themselves are in the menu (☰), the same list on every screen. */
    add(document.body, '<div id="modelS" class="sheet" hidden><div class="head"><h2>Parameters</h2><button class="btn" data-xs>Done</button></div>' +
      '<h3 id="exSName"></h3><p id="exSSub"></p><div id="exSEls"></div>' +
      '<div id="partsS" hidden></div>' +
      '<div id="waterS" hidden><h3>Water</h3><label class="field"><span>Draft, keel to waterline</span><input id="inSDraft" type="number" inputmode="decimal" step="any"><span class="u">m</span></label><p id="waterSLine"></p></div>' +
      '<h3>Mesh</h3><div class="seg" id="lvS"><button data-lv="0">Coarse</button><button data-lv="1">Normal</button><button data-lv="2">Fine</button></div><div id="meshS" hidden></div><p id="meshSInfo"></p>' + FEMCount.field('s') +
      '<h3>Values you can change</h3><div id="matS"></div><button class="btn" id="bSReset">Back to the starting set-up</button>' +
      '<h3>What the model assumes</h3><p>Plates and shells are flat four-node elements that bend, shear and stretch; solids are eight-node bricks, with wedges, pyramids and tetrahedra where a shape needs them. Lengths in metres, forces in kN, pressure in kPa on shells and MPa on solids, movements in mm, stresses in MPa. Z points up. The stress shown is the von Mises stress; on a shell it is the worse of the two faces.</p>' +
      LIMITS + '</div>' +
      '<div id="detailsS" class="sheet" hidden><div class="head"><h2 id="detSTitle">Results</h2><button class="btn" data-xs>Done</button></div><div id="detSBody"></div></div>');
    var exRow = document.querySelector('#menu .btnrow');
    if (exRow) {
      var h = '<h3>Plates, shells and solids (3D)</h3><div class="btnrow">', hm = '';   // hm: the examples answered by a trained model, in their own section
      listed().forEach(function (x) { var b = '<button class="btn" data-exo="' + x.id + '">' + esc(x.title) + '</button>'; if (x.group === 'ml') hm += b; else h += b; });
      add(exRow.parentNode, h + '</div>' + (hm ? '<h3>Machine learning (ML/DL)</h3><div class="btnrow">' + hm + '</div>' : ''), exRow.nextSibling);
      var how = document.querySelector('#menu [data-how]');   // how to use this screen, shown when the menu is opened from it
      if (how) add(how.parentNode, '<div data-how="s" hidden>' +       '<h3>How to use</h3><ol><li><b>Select</b>: choose <b>Node</b>, <b>Edge</b> or <b>Face</b>, then tap them one by one (tap again to drop one) or drag a <b>Box</b>: what lies fully inside it and can be seen is added. <b>Clear selection</b> starts over. Support and Load then work on the selection.</li><li><b>Support</b>: tap a named edge or face, then choose how it is held. Or choose <b>Selection</b> and hold the selected nodes, edges or faces: Fixed, Pinned (shells), or held along X, Y or Z only. Each support shows its usual symbol: a hatched wall for fixed, a triangle for pinned, a triangle on wheels for a roller that holds one way, two rails for a guide that leaves one way free.</li><li><b>Load</b>: tap a named edge or face, choose the kind of load and type its value. Or choose <b>Selection</b> to load each selected node, element edge or element face: a point force (kN), a line load (kN/m, half of q·L to each end) or a pressure (normal to the face, pushing away from the side you tapped) or load per area. A force can point along X, Y, Z or a vector you type, such as (1, 1, 0); the X, Y and Z parts are shown. <b>Wind</b> on faces pushes only on the faces that look into the wind, with p·max(0, −n·d) along the normal, where n is the outward normal and d the way the wind blows; type a pressure or a wind speed V, which gives p = ½ · 1.225 · V&sup2; (air at 1.225 kg/m&sup3;).</li><li><b>Erase</b>: tap a named edge or face, or the mark of a load or support on a node, edge or face, to remove it. Choose <b>Box</b> and drag a box round many, or press <b>On the selection</b>, then pick Loads, Supports or Both and press <b>Remove</b>; the count is shown first and Undo brings them back. A named edge or face goes with a box when all of it lies inside. <b>Clear all</b> removes every support and load at once and leaves the mesh and the values.</li>' +
      '<li><b>Solve</b> shows the original shape in grey and the deformed shape coloured by movement or by a stress picked from the list: von Mises, a component such as σxx or τxy, or a principal stress. Tap a point to read its values. <b>Range</b> under the picture has <b>Auto</b>, which stresses start with: the colours end at the stress that 99 % of the surface stays below, where a peak would else leave everything blue. <b>Full range</b> runs to the highest, or type two numbers. <b>Peak</b>, off to start with, pins the highest stress with its value, which the scale then names too: tap the pin to see it close by, and again to go back.</li><li><b>Modes</b> shows the natural frequencies and each vibration mode, moving. Pick how many beside it or in Parameters, up to 30: a floating model needs more, because its first six are the slow drifts and tilts of the whole body.</li><li><b>Heat</b>, in the View row: tap a named edge or face and hold it at a temperature, put a heat flow through it or cool it with a fluid. <b>Solve heat</b> shows the temperatures at rest, <b>In time</b> how they get there, and <b>Use in Solve</b> adds them to the loads, so Solve shows the stresses they cause.</li></ol>' + '</div>', how.nextSibling);
    }
    cv = $('cvS'); rctx = cv.getContext('2d'); ov = $('ovS'); ctx = ov.getContext('2d');
  }
  /* An example that needs the mesher, which has still to be read: true, and `then` runs once it is there. */
  function bring(id, then) {
    if (!FEMSX.mesher(id, function (ok) { hideToast(); if (ok) { then(); said(); } else { toast('The mesher could not be read. Check the connection and try again.', 'warn', 7000); if (!ui.on && !EX) { S.id = 'plate'; open(); } } })) return false;
    toast('Reading the mesher...', '', 20000); return true;
  }
  function pickExample(id) {
    if (bring(id, function () { pickExample(id); })) return;
    if (id === 'floater') { close(); if (window.FEMSketch3D) { window.FEMSketch3D.open(); if (window.FEMSketch3D.askCase) window.FEMSketch3D.askCase(); } return; }
    if (!FEMSX.LIST.some(function (x) { return x.id === id; })) return;
    timeOff(); cancelJob(); if (undoCfg) hideToast();
    if (id !== S.id) S.level = opens(id);
    S.id = id; ui.ranges = {}; ui.cut = {}; lookOff(); ui.sel = null; ui.result = null; ui.modes = null; D = null; ui.probe = -1; ui.mode = 'view';
    ui.dropped = 0; clearSel(); remodel(); homeView(); cam.fitted = false; fitView(); save(); sync(); syncSheet(); drawNow(); setHash(id);
    if (ui.dropped) toast(droppedText(), 'warn', 7000);
    else if (id === 'shape' && !EX.file) toast('This shape is a sample. Parameters has the button that opens an STL file of your own.', '', 8000);
  }
  /* Meshing a shape takes a moment: the screen says so first. */
  function meshing(id, fn) { if (id !== 'car' && id !== 'shape') { fn(); return; } toast('Meshing the shape...', '', 20000); setTimeout(function () { hideToast(); fn(); said(); }, 40); }
  function said() { if (!EX) return; if (EX.note) toast(EX.note, 'warn', 9000); else if (MARK && MARK.n) toast(lowText() + ' They are purple in the picture.', 'warn', 7000); }
  /* An STL file: it takes the place of the shape on show, with the settings a shape starts with. */
  function openFile(file) {
    if (!file) return; if (file.size > 60e6) { toast('That file is larger than 60 MB. Save it with fewer triangles.', 'warn', 7000); return; }
    toast('Reading ' + file.name + '...', '', 20000);
    var r = new FileReader(); r.onerror = function () { toast('The file could not be read.', 'warn', 6000); };
    r.onload = function () { setTimeout(function () { openShape(file.name, new Uint8Array(r.result)); }, 30); }; r.readAsArrayBuffer(file);
  }
  function openShape(name, bytes) {
    var why = ''; try { why = FEMSX.shapeFile(name, bytes); } catch (e) { why = 'It could not be read as an STL file.'; }
    if (why) { toast(name + ': ' + why, 'warn', 9000); return false; }
    var o = Object.assign({}, S.opt.shape), big = FEMSX.shapeSpan(); o.unit = big < 0.002 ? 'm' : 'mm'; o.h = 0; o.finer = null; S.opt.shape = o; delete S.cfg['shape file']; delete S.cfg['shape file cells'];   // a drawing no larger than two of its units is most likely in metres
    pickExample('shape'); if (EX.note) said(); else toast('Read in ' + (o.unit === 'm' ? 'metres' : 'millimetres') + ': ' + [0, 1, 2].map(function (k) { var v = EX.shape.surface.hi[k] - EX.shape.surface.lo[k]; return +(o.unit === 'm' ? v : v * 1e3).toPrecision(4); }).join(' x ') + ' ' + o.unit + '. Parameters has other units.', '', 8000);
    return true;
  }
  function droppedText() { return (ui.dropped === 1 ? 'A load on one element edge or face was' : ui.dropped + ' loads on element edges or faces were') + ' taken off, because the mesh changed and that edge or face is no longer there. Point forces moved to the nearest node.'; }
  function oneMesh() { var it = itemNow(); return it && it.needs ? it.needs(EX.opt) : -1; }   // the one size of the mesh that what is chosen can have, or -1
  function setLevel(lv) {
    var own = EX.opt && EX.opt.h; if (lv === S.level && !own) return; if (oneMesh() >= 0 && lv !== oneMesh()) { toast('This choice is made for the ' + ['Coarse', 'Normal', 'Fine'][oneMesh()] + ' mesh alone.', '', 5000); return; } if (own) S.opt[S.id] = Object.assign({}, EX.opt, { h: 0 });   // the size that was typed gives way
    var way = resultKind();
    timeOff(); cancelJob(); if (undoCfg) hideToast();
    S.level = lv; ui.sel = null; ui.result = null; ui.modes = null; D = null; ui.probe = -1; if (ui.mode === 'result' || ui.mode === 'modes') ui.mode = 'view';
    ui.dropped = 0; clearSel(); remodel(); save(); sync(); syncSheet(); drawNow();
    if (ui.dropped) toast(droppedText(), 'warn', 7000);
    again(way);
  }
  /* Another kind of element for one part of the example: the model is built again, what is set on it stays where it still fits. */
  function setOption(key, val) {
    if (!EX.opt || EX.opt[key] === val || !(key in EX.opt)) return;
    var was = ui.mode === 'result' && !!ui.result, lv = S.level;
    timeOff(); cancelJob(); if (undoCfg) hideToast();
    var o = Object.assign({}, EX.opt); o[key] = val; S.opt[S.id] = o;
    function set(c) { return (c.pts || []).length + (c.psup || []).length + c.loads.filter(function (l) { return l.v; }).length + Object.keys(c.sup).length; }
    var had = set(CFG), kept = store(), old = {}, dOld = FEMSX.defaults(EX).sup, supOld = CFG.sup;
    EX.regions.forEach(function (r) { old[r.name] = 1; });
    ui.ranges = {}; ui.cut = {}; lookOff(); ui.sel = null; ui.result = null; ui.modes = null; D = null; ui.probe = -1; if (ui.mode === 'result' || ui.mode === 'modes') ui.mode = 'view';
    var span = size; ui.dropped = 0; clearSel(); remodel(); if (size > 1.4 * span || span > 1.4 * size) { cam.fitted = false; fitView(); }   // a shape of another size is brought into view
    // a part that comes with the choice brings its own hold: the foot of a tower that no longer floats is held again,
    // and so does a part built anew that cannot take the hold it had
    if (S.level !== lv) toast('The mesh is now ' + ['Coarse', 'Normal', 'Fine'][S.level] + ': this choice is made for it alone.', '', 5000);
    if (store() !== kept) { save(); sync(); syncSheet(); drawNow(); if (was) solve(); return; }   // the same part in another size: it has its own loads and supports
    var dNew = FEMSX.defaults(EX), came = 0, went = 0;
    EX.regions.forEach(function (r) { if ((!old[r.name] || supOld[r.name]) && dNew.sup[r.name] && !CFG.sup[r.name]) { CFG.sup[r.name] = dNew.sup[r.name]; came++; } });
    Object.keys(dOld).forEach(function (n) { if (supOld[n] === dOld[n] && !EX.byName[n]) went++; });   // and the hold of a part that went with the choice is no loss
    save(); sync(); syncSheet(); drawNow();
    var lost = had - went - (set(CFG) - came);   // what sat on the part that was built anew has no place in the new one
    if (lost > 0) toast((lost === 1 ? 'One load or support was' : lost + ' loads and supports were') + ' taken off, because the part they were on is built anew.', 'warn', 7000);
    if (was) solve();
  }
  /* The numbers an example is made from (its sides, where its load sits): it is built again with them, and what is set on it stays. A slider calls this at every move. */
  /* the mesh an example opens at: Normal, or its own (level) */
  function opens(id) { var it = FEMSX.LIST.filter(function (x) { return x.id === id; })[0]; return it && it.level !== undefined ? it.level : 1; }
  function setNums(o) {
    var had = pts().length + psups().length, lost;
    timeOff(); cancelJob(); if (undoCfg) hideToast();
    S.opt[S.id] = Object.assign({}, EX.opt, o);
    ui.sel = null; ui.result = null; ui.modes = null; D = null; ui.probe = -1; if (ui.mode === 'result' || ui.mode === 'modes') ui.mode = 'view';
    ui.dropped = 0; clearSel(); remodel(); if (cam.auto) fitView(); saveSoon();
    lost = had - pts().length - psups().length; if (lost > 0) toast((lost === 1 ? 'One load or support' : lost + ' loads and supports') + ' placed on the mesh came off, because the mesh has moved.', 'warn', 6000);
  }
  function typeNum(key, val, box) {
    var it = FEMSX.LIST.filter(function (x) { return x.id === S.id; })[0], q = it.nums.filter(function (n) { return n.key === key; })[0], v = parseFloat(val), way = resultKind(), o = {};
    if (!(v >= q.lo && v <= q.hi)) { toast(q.label + ': between ' + q.lo + ' and ' + q.hi + ' ' + q.unit + '.', 'warn', 5000); box.value = +EX.opt[key].toPrecision(6); return; }
    o[key] = v; setNums(o); sync(); syncSheet(); draw(); again(way);
  }
  /* what is on show, to have the same again after a change: '' nothing, 'ml' the prediction of the trained model, 'heat' temperatures, 'fe' the solver's answer */
  function resultKind() { var r = ui.mode === 'result' && ui.result; return !r ? '' : r.ml ? 'ml' : r.heat ? 'heat' : 'fe'; }
  function again(way) { if (way === 'ml') window.FEMMLUI.predict(); else if (way) solve(way === 'heat' ? { heat: 1 } : undefined); }
  function on(id, ev, fn) { $(id).addEventListener(ev, fn); }
  function bind() {
    cv.addEventListener('pointerdown', onDown); cv.addEventListener('pointermove', onMove);
    cv.addEventListener('pointerup', onUp); cv.addEventListener('pointercancel', onUp);
    cv.addEventListener('wheel', onWheel, { passive: false });
    cv.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    ['touchstart', 'touchmove'].forEach(function (n) { cv.addEventListener(n, function (e) { if (e.cancelable) e.preventDefault(); }, { passive: false }); });
    each('[data-exo]', function (b) { b.addEventListener('click', function () { $('backdrop').click(); var id = b.getAttribute('data-exo') || undefined; if (id === S.id && ui.on) return; meshing(id || (EX ? '' : S.id), function () { open(id); }); }); });
    on('bSFit', 'click', function () { disarmS(); if (ui.look) { setSection(ui.look.clip); ui.look = null; sync(); } FLY = null; still(); homeView(); fitView(); draw(); saveSoon(); });
    on('bSMenu', 'click', function () {   // the examples, the same menu as on the other screens, with how to use this one
      disarmS();
      each('#menu [data-how]', function (d) { d.hidden = d.getAttribute('data-how') !== 's'; });
      each('#menu .btnrow .btn', function (b) { var on = b.getAttribute('data-exo') === S.id; b.classList.toggle('cur', on); if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
      openSheet('menu');
    });
    each('#bSParams, #oSResult [data-par], #oSModes [data-par]', function (b) { b.addEventListener('click', function () { disarmS(); syncSheet(); openSheet('modelS'); }); });   // in the rows of View, Solve and Modes
    each('#menu [data-close]', function (b) { b.addEventListener('click', closeSheets); });
    $('backdrop').addEventListener('click', closeSheets);
    each('[data-xs]', function (b) { b.addEventListener('click', closeSheets); });
    each('#toolsS button[data-ms]', function (b) { b.addEventListener('click', function () { blurVal(); setMode(b.getAttribute('data-ms')); }); });
    on('bSSolve', 'click', solve);
    on('bSHeat', 'click', function () { blurVal(); if (EX.noHeat) { toast(FEMSX.NOHEAT, 'warn', 6000); return; } if (FEMS.hasParts(EX.model)) { toast(FEMS.MSG.lines, 'warn', 6000); return; } setMode('heat'); });
    on('bSModes', 'click', function () { blurVal(); showModes(); });
    FEMCount.bind('s', setCount);
    on('tSMesh', 'click', function () { S.mesh = !S.mesh; save(); sync(); draw(); });
    /* the section plane */
    function clipped(now) { setClip(); save(); sync(); if (now) drawNow(); else draw(); }
    on('tSClip', 'click', function () { var c = S.clip; c.on = !c.on; if (c.on) c.sgn = basis().d[c.axis] >= 0 ? 1 : -1; if (ui.look) ui.look.clip = Object.assign({}, c); clipped(); resizeSoon(); });   // the half towards you is taken away
    each('[data-cs]', function (b) { b.addEventListener('click', function () {
      var c = S.clip, a = +b.getAttribute('data-cs'); if (a === c.axis || !(BX[a][1] - BX[a][0] > CEPS)) return;
      c.axis = a; c.f = 0.5; c.sgn = basis().d[a] >= 0 ? 1 : -1; clipped();
    }); });
    on('clipSPos', 'input', function () { var v = parseFloat(this.value), a = S.clip.axis, lo = BX[a][0], hi = BX[a][1]; if (!isFinite(v) || !(hi > lo)) return; S.clip.f = clamp((v - lo) / (hi - lo), 0, 1); setClip(); this.setAttribute('aria-valuetext', clipText()); draw(); saveSoon(); });
    [['bSClipDn', -1], ['bSClipUp', 1]].forEach(function (p) { on(p[0], 'click', function () {
      var c = S.clip, a = c.axis, lo = BX[a][0], hi = BX[a][1], st = clipStep(a); if (!(hi > lo)) return;
      var v = Math.round((clipPos() + st * p[1]) / st) * st; c.f = clamp((v - lo) / (hi - lo), 0, 1); clipped();
    }); });
    on('bSFlip', 'click', function () { S.clip.sgn = -S.clip.sgn; clipped(); });
    on('supSBtns', 'click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-sup]') : null, r = region(ui.sel); if (!b || !r) return;
      var k = b.getAttribute('data-sup'); if (k === 'free') delete CFG.sup[r.name]; else if (FEMSX.supportOf(r, k)) CFG.sup[r.name] = k;
      changed(2);
    });
    on('kindS', 'click', function (e) { var b = e.target.closest ? e.target.closest('[data-kind]') : null; if (b) { blurVal(); setKind(b.getAttribute('data-kind')); } });
    var inp = $('loadSVal');
    inp.addEventListener('input', function () {
      var l = loadOn(ui.sel), v = parseFloat(inp.value); if (!l) return;
      if (l.k === 'h') { if (!isFinite(v)) return; if (Math.abs(v) > HMAX) { v = v < 0 ? -HMAX : HMAX; toast('The water level is kept within ' + grp(HMAX) + ' m.', 'warn'); } l.top = v; }
      else { if (isFinite(v) && v > VMAX) { v = VMAX; toast('The largest value this box takes is ' + grp(VMAX) + ' ' + unitOf(l.k) + '.', 'warn'); } l.v = isFinite(v) && v > 0 ? v * factor(l.k) : 0; }
      changed(1);
    });
    /* when the typing is over the box shows what the model took */
    inp.addEventListener('change', function () { var l = loadOn(ui.sel); if (l) showVal(l); });
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') inp.blur(); });
    each('[data-ds]', function (b) { b.addEventListener('click', function () {
      var l = loadOn(ui.sel); if (!l || l.k !== 'f') return;
      var q = b.getAttribute('data-ds'), d = [0, 0, 0];
      if (q === 'vec') { if (!l.dv) l.dv = l.d.map(function (v) { return +v.toFixed(4); }); changed(1); return; }
      d[+q.charAt(0)] = q.charAt(1) === '-' ? -1 : 1; l.d = d; delete l.dv; changed(1);
    }); });
    var ZERO = 'A direction of (0, 0, 0) points nowhere, so the load keeps the direction it had.';
    /* a direction typed as a vector: taken once it points somewhere; (0, 0, 0) is refused */
    function vecBox(pre, get, put) {
      [0, 1, 2].forEach(function (i) {
        var el = $(pre + i);
        el.addEventListener('input', function () { var d = readVec(pre); if (!get()) return; if (vecOk(d)) { put(d); changed(1); } else $(pre + 'Comp').textContent = 'Give the vector at least one value that is not 0.'; });
        el.addEventListener('change', function () { var g = get(); if (!g) return; if (!vecOk(readVec(pre))) toast(ZERO, 'warn', 5000); [0, 1, 2].forEach(function (j) { $(pre + j).value = trim(+g[j], 4); }); sync(); });
        el.addEventListener('keydown', function (e) { if (e.key === 'Enter') el.blur(); });
      });
    }
    vecBox('vs', function () { var l = loadOn(ui.sel); return l && l.k === 'f' && l.dv ? l.dv : null; }, function (d) { var l = loadOn(ui.sel); l.dv = d; l.d = unitV(d); });
    function tp() { return ui.pk === 'sel' && curSel().length ? selTemplate() : null; }
    vecBox('pv', function () { var p = tp(); return !p ? null : p.d === 'w' ? p.wd : Array.isArray(p.d) ? p.d : null; }, function (d) { var w = tp().d === 'w'; applyLoad(function (p) { if (w) { if (p.t === 'f') { p.d = 'w'; p.wd = d.slice(); } } else { p.d = d.slice(); p.vec = true; delete p.wd; } }, true); });
    each('[data-pk]', function (b) { b.addEventListener('click', function () { blurVal(); ui.pk = b.getAttribute('data-pk'); hideToast(); sync(); draw(); }); });
    each('[data-sf]', function (b) { b.addEventListener('click', function () { blurVal(); ui.sf = b.getAttribute('data-sf'); hideToast(); sync(); draw(); }); });
    each('[data-sw]', function (b) { b.addEventListener('click', function () { blurVal(); ui.sw = b.getAttribute('data-sw'); toast(ui.sw === 'box' ? 'Drag a box to select. Two fingers still move and zoom.' : 'Tap to select. Drag to turn the model.'); sync(); draw(); }); });
    each('.selClr', function (b) { b.addEventListener('click', function () { blurVal(); clearSel(); toast('Selection cleared.'); sync(); draw(); }); });
    on('psupBtns', 'click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-psup]') : null; if (!b || !curSel().length) return;
      var k = b.getAttribute('data-psup'), n = curSel().length; setSelSup(k);
      toast(k === 'free' ? (n === 1 ? 'The ' + PK[ui.sf].replace('element ', '') + ' is free now.' : 'The ' + selName(ui.sf, n) + ' are free now.') : SUPK[k] + ' on ' + selName(ui.sf, n) + '.');
    });
    on('kindP', 'click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-pkind]') : null; if (!b || !curSel().length) return;
      if (b.getAttribute('data-pkind') === 'none') { var ks = selKeys(); CFG.pts = pts().filter(function (p) { return !ks[keyOf(p)]; }); changed(1); }
      else if (!selTemplate()) { applyLoad(null); toast('Load put on ' + selName(ui.sf, curSel().length) + '. Set its value and direction below.'); }
    });
    var pin = $('pickSVal');
    pin.addEventListener('input', function () {
      var p = tp(), v = parseFloat(pin.value); if (!p) return;
      if (isFinite(v) && v > VMAX) { v = VMAX; toast('The largest value this box takes is ' + grp(VMAX) + ' ' + pickUnit(p.t) + '.', 'warn'); }
      var val = isFinite(v) && v > 0 ? v * pickFac(p.t) : 0; applyLoad(function (q) { q.v = val; });
    });
    pin.addEventListener('change', function () { var p = tp(); if (p) pin.value = p.v ? String(+(p.v / pickFac(p.t)).toPrecision(6)) : ''; });
    pin.addEventListener('keydown', function (e) { if (e.key === 'Enter') pin.blur(); });
    var wv = $('windV');
    wv.addEventListener('input', function () { var p = tp(), V = parseFloat(wv.value); if (!p) return; var pr = isFinite(V) && V > 0 ? 0.5 * RHO_AIR * V * V : 0; if (pr > VMAX * pickFac('f')) { pr = VMAX * pickFac('f'); toast('That wind is stronger than this box takes.', 'warn'); } applyLoad(function (q) { q.v = pr; }); });
    wv.addEventListener('change', function () { sync(); });
    wv.addEventListener('keydown', function (e) { if (e.key === 'Enter') wv.blur(); });
    each('[data-pd]', function (b) { b.addEventListener('click', function () {
      var p0 = tp(); if (!p0) return;
      var q = b.getAttribute('data-pd'), d = [0, 0, 0];
      if ((q === 'n' || q === 'w') && p0.t !== 'f') return;
      if (q === 'vec') { var e0 = entOf(p0); d = p0.d === 'w' ? p0.wd.slice() : Array.isArray(p0.d) ? p0.d.slice() : (e0 ? FEMSX.pickDir(EX, p0, e0) : [0, 0, -1]).map(function (v) { return +v.toFixed(4); }); }
      else if (q !== 'n' && q !== 'w') d[+q.charAt(0)] = q.charAt(1) === '-' ? -1 : 1;
      var wd = p0.wd ? p0.wd.slice() : Array.isArray(p0.d) ? p0.d.slice() : [1, 0, 0];
      applyLoad(function (p) {
        if (q === 'n') { p.d = 'n'; delete p.vec; delete p.wd; if (SHELL && !p.s) p.s = 1; }
        else if (q === 'w') { p.d = 'w'; p.wd = wd.slice(); delete p.vec; }
        else { p.d = d.slice(); delete p.wd; if (q === 'vec') p.vec = true; else delete p.vec; }
      });
      if (q === 'w') toast('Wind on the selected faces. It pushes only on those that look into it. Set where it blows below.');
    }); });
    on('bPFlip', 'click', function () { if (!tp()) return; applyLoad(function (p) { if (p.d === 'n') p.s = p.s === -1 ? 1 : -1; }); toast('It now pushes from the other side of the faces.'); });
    on('bSClearAll', 'click', function () {
      if (!nCarried()) { disarmS(); toast('Nothing to clear.'); return; }
      if (!armS) { this.textContent = 'Tap again to clear'; this.classList.add('on'); armSAt = Date.now(); armS = setTimeout(disarmS, 3500); return; }
      if (Date.now() - armSAt < 400) return;   // a double tap is one tap made twice, not a yes
      disarmS(); erase(2, function () { CFG.sup = {}; CFG.loads = []; CFG.g = 0; CFG.pts = []; CFG.psup = []; }, 'All supports and loads removed.');
    });
    each('[data-sew]', function (b) { b.addEventListener('click', function () { ui.rm.way = b.getAttribute('data-sew'); rmCancel(); sync(); draw(); toast(ui.rm.way === 'box' ? 'Drag a box: the loads and supports fully inside it are marked, and Remove takes them away. Two fingers still turn and zoom.' : 'Tap a named edge or face, or a mark, to remove it.'); }); });
    each('[data-srw]', function (b) { b.addEventListener('click', function () { ui.rm.what = b.getAttribute('data-srw'); sync(); draw(); }); });
    on('bSRmSel', 'click', rmSel);
    on('bSRm', 'click', doRm);
    on('bSRmNo', 'click', function () { rmCancel(); sync(); draw(); toast('Nothing was removed.'); });
    on('bSNoGrav', 'click', function () { if (CFG.g) erase(1, function () { CFG.g = 0; }, 'Own weight removed.'); });
    on('toastS', 'click', function (e) {
      if (e.target && e.target.id === 'bSUndo') undoErase();
      else if (e.target && e.target.id === 'bSStop' && busy) { cancelJob(); toast(FEMS.MSG.stopped, '', 2500); }
    });
    on('tSGrav', 'click', function () { CFG.g = CFG.g ? 0 : 1; toast(CFG.g ? 'The weight of the structure is now a load.' : 'The weight of the structure is no longer a load.'); changed(1); });
    $('resSField').addEventListener('change', function () {
      var f = fieldOf(this.value), why = f.signed && ui.result ? ui.result.field.zero(f.id) : '';
      if (why) { this.value = S.field; toast(why, 'warn', 7000); return; }   // a stress this model cannot have: say why, and keep the picture
      S.field = f.id; setField(false); save(); sync(); draw();
    });
    each('[data-face]', function (b) { b.addEventListener('click', function () { S.face = +b.getAttribute('data-face'); setField(false); save(); sync(); draw(); }); });
    ui.rg = FEMRange.control('rgS', {
      field: function () { return ui.mode === 'result' && ui.result && !ui.result.heat ? fieldOf(S.field) : null; },
      scale: function () { return scaleOf(fieldOf(S.field)); },
      setUnit: function (kd, u) { if (kd === 'u') S.unitU = u; else S.unitS = u; },
      ranges: function () { return ui.ranges; },
      apply: function () { setField(false); save(); sync(); draw(); },
      toast: function (m) { toast(m, 'warn'); }
    });
    on('bSScaleDown', 'click', function () { var i = STEPS.indexOf(nice(ui.scale)); ui.scale = STEPS[Math.max(0, i - 1)]; sync(); draw(); });
    on('bSScaleUp', 'click', function () { var i = STEPS.indexOf(nice(ui.scale)); ui.scale = STEPS[Math.min(STEPS.length - 1, i + 1)]; sync(); draw(); });
    on('bSReplay', 'click', replay);
    on('bSPeak', 'click', function () { setPeak(!ui.peak); });
    on('bSDetails', 'click', function () { if (ui.result && ui.result.light && window.FEMTime) window.FEMTime.chart(); else if (ui.result) { details(); openSheet('detailsS'); } });
    function stepMode(d) { var n = ui.modes.list.length; ui.modeIx = (ui.modeIx + n + d) % n; setModeShape(); sync(); draw(); }
    on('bSModePrev', 'click', function () { if (ui.modes) stepMode(-1); });
    on('bSModeNext', 'click', function () { if (ui.modes) stepMode(1); });
    on('bSAmpDown', 'click', function () { ui.amp = AMPS[Math.max(0, AMPS.indexOf(ui.amp) - 1)]; sync(); draw(); });
    on('bSAmpUp', 'click', function () { ui.amp = AMPS[Math.min(AMPS.length - 1, AMPS.indexOf(ui.amp) + 1)]; sync(); draw(); });
    on('bSPlay', 'click', function () { ui.play = !ui.play; if (ui.play) animT0 = clock() - 425; sync(); draw(); });
    on('bSModeList', 'click', function () { if (ui.modes) { modeDetails(); openSheet('detailsS'); } });
    on('detSBody', 'click', function (e) {
      var t = e.target.closest ? e.target.closest('[data-mode]') : null;
      if (t && ui.modes) { ui.modeIx = clamp(+t.getAttribute('data-mode') | 0, 0, ui.modes.list.length - 1); setModeShape(); sync(); closeSheets(); draw(); return; }
    });
    each('[data-lv]', function (b) { b.addEventListener('click', function () { var lv = +b.getAttribute('data-lv'); if (lv !== S.level || (EX.opt && EX.opt.h)) meshing(S.id, function () { setLevel(lv); }); }); });
    on('partsS', 'click', function (e) { var b = e.target.closest && e.target.closest('[data-po]'); if (b) { var q = b.getAttribute('data-po').split(':'); if (EX.opt[q[0]] !== q[1]) meshing(S.id, function () { setOption(q[0], q[1]); }); } if (e.target.closest && e.target.closest('[data-file]')) { var f = document.createElement('input'); f.type = 'file'; f.style.display = 'none'; f.addEventListener('change', function () { f.remove(); closeSheets(); openFile(f.files && f.files[0]); }); document.querySelectorAll('input.pick').forEach(function (o) { o.remove(); }); f.className = 'pick'; document.body.appendChild(f); f.click(); } });
    on('partsS', 'change', function (e) { var k = e.target.getAttribute && e.target.getAttribute('data-num'); if (k) typeNum(k, e.target.value, e.target); });
    on('meshS', 'input', function (e) { var k = e.target.getAttribute('data-mq'); if (k && k !== 'low') wantMesh(); });
    on('meshS', 'change', function (e) { if (e.target.getAttribute('data-mq') === 'low') setLow(parseFloat(e.target.value), e.target); });
    on('meshS', 'keydown', function (e) { if (e.key === 'Enter' && e.target.blur && e.target.getAttribute('data-mq')) e.target.blur(); });
    on('meshS', 'click', function (e) {
      var b = e.target, k = b.getAttribute && b.getAttribute('data-mn'), q = EX.opt.finer && finNow(); if (b.id === 'bSMesh') meshAgain();
      else if (k === 's' && q.near.indexOf('s') < 0 && !q.spot.length) askSpot(); else if (k) finSet({ near: FEMSX.finerOf({ near: q.near.indexOf(k) >= 0 ? q.near.replace(k, '') : q.near + k }).near });
      else if (b.getAttribute && b.getAttribute('data-mb')) finSet({ by: +b.getAttribute('data-mb') }); else if (b.id === 'bSSpot') askSpot(); else if (b.id === 'bSSpotNo') finSet({ spot: [], near: q.near.replace('s', '') });
    });
    on('partsS', 'keydown', function (e) { if (e.key === 'Enter' && e.target.blur && e.target.getAttribute('data-num')) e.target.blur(); });
    on('inSDraft', 'change', function (e) { setDraft(e.target.value, e.target); });
    on('inSDraft', 'keydown', function (e) { if (e.key === 'Enter' && e.target.blur) e.target.blur(); });
    on('matS', 'change', function (e) { var k = e.target.getAttribute && e.target.getAttribute('data-mat'); if (k) setMat(k, e.target.value, e.target); });
    on('matS', 'keydown', function (e) { if (e.key === 'Enter' && e.target.blur) e.target.blur(); });
    on('bSReset', 'click', function () {
      var way = resultKind(), it = FEMSX.LIST.filter(function (x) { return x.id === S.id; })[0];
      if (it.nums) { delete S.opt[S.id]; EX.opt = {}; setNums({}); } else if (it.mesh) setNums(it.mesh.reduce(function (o, q) { o[q.key] = q.v; return o; }, { finer: null }));
      CFG = S.cfg[store()] = FEMSX.defaults(EX); EX.model.mat = CFG.mats; ui.sel = null; changed(2); syncSheet(); if (way) again(way === 'ml' ? way : 'fe'); else toast('The starting set-up is back.');
    });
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
    try { var cs = window.getComputedStyle($('optsS')); insL = Math.max(0, (parseFloat(cs.paddingLeft) || 10) - 10); insR = Math.max(0, (parseFloat(cs.paddingRight) || 10) - 10); } catch (e) { insL = insR = 0; }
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
  /* the picture at its sharpness at rest (rd), or at half of it while the model is moved by hand */
  function sizes() {
    var w = Math.max(1, Math.round(cw * rd)), h = Math.max(1, Math.round(ch * rd));
    rs = soft ? Math.min(rd, Math.max(rd / 2, 0.5)) : rd; bw = Math.max(1, Math.round(cw * rs)); bh = Math.max(1, Math.round(ch * rs));
    cv.width = bw; cv.height = bh;
    ghost = null; var pic = PIC.size(rctx, w, h, bw, bh); img = pic.img; zb = pic.zb; idb = pic.idb;
  }
  /* the view was turned, moved or pinched: the first time, the picture goes to half size, which is drawn at once since the canvas is wiped */
  function moving() { if (soft || !img) { draw(); return; } soft = true; sizes(); drawNow(); }
  /* the moving stopped: the picture is sharp again, and fresh for the next tap */
  function still() { if (soft) { soft = false; sizes(); drawNow(); } }
  /* a closed screen gives its pictures back to the phone; opening it again makes new ones */
  function rest() { soft = false; FLY = null; img = zb = idb = ghost = null; PIC.free(); cv.width = cv.height = ov.width = ov.height = 1; }
  function open(id) {
    if (bring(id || S.id, function () { open(id); })) return;
    if (window.FEMSketch3D && window.FEMSketch3D.ui && window.FEMSketch3D.ui.on) window.FEMSketch3D.close();
    if (id && id !== S.id && FEMSX.LIST.some(function (x) { return x.id === id; })) { if (ui.on) { pickExample(id); return; } S.id = id; S.level = opens(id); EX = null; camSaved = false; }
    if (ui.on) return;
    if (!EX) { ui.sel = null; ui.result = null; ui.modes = null; D = null; ui.mode = 'view'; remodel(); if (!camSaved) homeView(); camSaved = true; cam.fitted = false; }
    ui.on = true; $('app').classList.add('m3s'); window.FEMSketch.x.places();
    var b = document.querySelector('#top .brand'); if (b) brand0 = b.textContent;
    S.open = true; save(); sync(); resize(); draw();
    resizeSoon(); setTimeout(resize, 60); setTimeout(resize, 400);
  }
  function close() {
    if (!ui.on) return;
    if (ui.look) { lookBack(); setClip(); }
    timeOff(); cancelJob(); hideToast(); closeSheets();
    ui.on = false; $('app').classList.remove('m3s'); window.FEMSketch.x.places(); rest();
    var b = document.querySelector('#top .brand'); if (b && brand0) b.textContent = brand0;
    S.open = false; save();
    try { if (hashId() && window.history && history.replaceState) history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* the link keeps its ending */ }
    try { window.dispatchEvent(new Event('resize')); } catch (e2) { /* the 2D app sizes itself on the next resize */ }
    try { if (window.FEMSketch && window.FEMSketch.resume) window.FEMSketch.resume(); } catch (e3) { /* a playing 2D mode starts again on its next tap */ }
  }
  /* a link that names an example keeps naming the one that is shown */
  function setHash(id) { try { if (hashId() && hashId() !== id && window.history && history.replaceState) history.replaceState(null, '', location.pathname + location.search + '#' + id); } catch (e) { /* the link keeps its ending */ } }
  /* a link that ends in #plate, #tank and so on opens that example */
  function hashId() { var h = (location.hash || '').replace(/^#/, '').toLowerCase(); return FEMSX.LIST.some(function (x) { return x.id === h; }) ? h : ''; }
  function init() {
    palette(); load(); mount(); bind();
    try { calm = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { calm = false; }
    var h = hashId(), floater = window.FEMSketch3D && window.FEMSketch3D.ui && window.FEMSketch3D.ui.on;
    if (h) open(h); else if (S.open && !floater) open(); else if (S.open) { S.open = false; save(); }
    window.addEventListener('hashchange', function () { var q = hashId(); if (q && (!ui.on || q !== S.id)) open(q); });
  }
  try { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init(); }
  catch (err) { if (window.console) console.error(err); }
  window.FEMSketchS = { state: function () { return S; }, ui: ui, cam: cam, open: open, close: close, pick: pickExample, level: setLevel, option: setOption, shape: openShape, solve: solveNow, modes: modesNow, runModes: runModes, setMode: setMode, tap: tap, fit: fitView, draw: frame,
    example: function () { return EX; }, cfg: function () { return CFG; }, arrows: function () { return LV; }, changed: changed, screen: function (n) { return [sx(n), sy(n)]; }, visible: vis, spot: function (name) { return spot(region(name)); }, tagAt: function (name) { var r = region(name), i; for (i = hits.length - 1; i >= 0; i--) if (hits[i].r === r) return [(hits[i].x0 + hits[i].x1) / 2, (hits[i].y0 + hits[i].y1) / 2]; return null; }, regionAt: regionAt,
    labels: function () { return hits; }, buffers: function () { return { img: img, idb: idb, zb: zb, bw: bw, bh: bh, rs: rs }; }, busy: function () { return busy; }, tints: function () { return FT; }, pin: function () { return ui.pin && ui.pinBox ? Object.assign({ spot: pinSpot(), box: ui.pinBox }, ui.pin) : null; }, scale: function (id) { return scaleOf(fieldOf(id || S.field)); }, hot: function (id) { return hotOf(fieldOf(id || S.field), ui.result); },
    x: { base: timeBase, show: timeShow, end: timeEnd, toast: toast, hideToast: hideToast, fmtR: fmtR, grp: grp, where: where, sync: sync, shell: function () { return SHELL; },
      solve: solve, changed: function (w) { changed(w); syncInfo(); }, setMode: setMode, heatShow: heatShow, nums: setNums, heatEnd: heatEnd, heatText: heatText, heatSet: function () { return heatSet(CFG); }, region: region, bgOn: bgOn,
      sheet: function () { details(); openSheet('detailsS'); }, paused: function (p) { paused = !!p; if (!p) draw(); } } };
})();
