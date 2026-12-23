/* FEM Sketch: the 3D model of an object from a photo, as a picture that can be turned and as sizes that can be typed.
   The model itself, the rule for a changed size and its closed surface are in source/photo/solid.js (FEMSolid); this file draws it on the
   canvas of the photo screen (uiphoto.js) and fills the boxes under it. It draws any closed surface of triangles, and only the sizes
   know that this one is an outline with a depth, so that a model made in another way can stand here too. */
var FEMModelUI = (function () {
  'use strict';
  var F = typeof FEMSolid !== 'undefined' ? FEMSolid : null, P = typeof FEMPhoto !== 'undefined' ? FEMPhoto : null, PIC = typeof FEMDraw !== 'undefined' ? FEMDraw : null;
  var PI = Math.PI, KEY = 'femmobile.model.v1', UNIT = { mm: 0.001, cm: 0.01, m: 1 };
  var FRONT = { az: -PI / 2, el: 0 }, START = { az: -PI / 2 + 0.55, el: 0.36 }, MAXPIX = 760000;
  var GREY = [205, 210, 218], BLUE = [91, 141, 255], MARK = '#ffd400';
  function $(id) { return document.getElementById(id); }
  /* m: the model on show. p: the part, s: its surface, hist: the parts before each change, sel: 'all', 'side 3' or 'hole 1', what the boxes in the
     second row belong to; keep: scale the whole outline with a size; why, bad: what was wrong with the last size typed, and how often one was refused;
     seen: how many of those were on the screen when the finger went down; said: a word about how the model came to be; from: its outline and holes at
     the start; pic: the photo and where the outline lies in it, if there is one; first: where its corners lay then. */
  var m = null, cam = { az: START.az, el: START.el, zoom: 1, dx: 0, dy: 0 }, cw = 320, ch = 320, low = null, lx = null, buf = null, bw = 0, bh = 0, rs = 1;
  var X, Y, Z, after = function () {}, ptr = {}, gest = null;

  function unit() { return UNIT[m.unit]; }
  /* a number as it was typed, up to six digits; any other with four */
  function fmt(v, u) { var a = v / (u || unit()), b = +a.toPrecision(6); return String(Math.abs(a - b) <= 1e-9 * a ? b : +a.toPrecision(4)); }
  function withUnit(v) { return fmt(v) + ' ' + m.unit; }
  /* a volume in the unit that reads best */
  function litres(v) { var a = v >= 0.1 ? [v, 'm\u00b3'] : v >= 1e-3 ? [v * 1e3, 'litres'] : [v * 1e6, 'cm\u00b3']; return +a[0].toPrecision(3) + ' ' + a[1]; }
  function build() { m.s = F.surface(m.p); var n = m.s.X.length / 3; X = new Float32Array(n); Y = new Float32Array(n); Z = new Float32Array(n); m.box = F.box(m.p.o); }
  /* where the corners and the holes lie, as shares of the width and the height; while that stays, the photo still fits on the face */
  function places() { var b = F.box(m.p.o), out = []; [m.p.o].concat(m.p.holes).forEach(function (o) { o.pts.forEach(function (q) { out.push(q[0] / b.w, q[1] / b.h); }); }); return out; }
  function fits() { var a = m.first, b = places(); return !!m.pic && a.length === b.length && a.every(function (v, i) { return Math.abs(v - b[i]) < 0.02; }); }
  function lines() { var out = m.p.o.pts.map(function (q, k) { return { of: 'side ' + k, o: m.p.o, k: k }; }); m.p.holes.forEach(function (h, i) { out.push({ of: 'hole ' + i, o: h, k: -1 }); }); return out; }
  function nameOf(of) { var i = +of.split(' ')[1]; return /^side/.test(of) ? (m.p.o.sweep[i] ? 'Round side ' : 'Side ') + (i + 1) : 'Hole ' + (i + 1); }

  /* ---------- the model comes and goes ---------- */
  /* p: a part. o: { unit, pic: { img, W, H, box, turns } } the photo, its size, the box of the outline in it and how the outline was turned since; fresh:
     what to do when the words or boxes under the picture have to follow. */
  function start(p, o) {
    m = { p: p, s: null, hist: [], sel: 'all', keep: false, pic: o.pic || null, show: !!o.pic, first: null, unit: UNIT[o.unit] ? o.unit : 'mm', why: '', bad: 0, seen: 0, said: o.said || '' };
    after = o.fresh || function () {}; buf = null; ptr = {}; gest = null; home(START); build(); m.first = places(); m.from = shape(p);
  }
  /* a model that was left for the outline and is wanted back as it was */
  function resume(was) { m = was; m.why = ''; buf = null; ptr = {}; gest = null; build(); }
  function shape(p) { return JSON.stringify([p.o, p.holes]); }
  function stop() { if (!m) return; m = null; buf = null; ptr = {}; gest = null; PIC.free(); if (low) low.width = low.height = 1; }
  function home(v) { cam.az = v.az; cam.el = v.el; cam.zoom = 1; cam.dx = cam.dy = 0; }
  function atFront() { return Math.abs(cam.az - FRONT.az) < 1e-6 && Math.abs(cam.el) < 1e-6; }
  /* The last model is kept on this device: its shape and sizes, not the photo. */
  function save() { try { localStorage.setItem(KEY, JSON.stringify({ v: 1, unit: m.unit, part: m.p })); return !!saved(); } catch (e) { return false; } }
  function saved() { try { var d = JSON.parse(localStorage.getItem(KEY) || 'null'), p = d && d.v === 1 ? F.read(d.part) : null; return p ? { part: p, unit: UNIT[d.unit] ? d.unit : 'mm' } : null; } catch (e) { return null; } }

  /* taken off the device: what was there is returned, for an Undo right after, and is gone with the page */
  function drop() { try { var d = localStorage.getItem(KEY); localStorage.removeItem(KEY); return d && localStorage.getItem(KEY) === null ? d : ''; } catch (e) { return ''; } }
  function putBack(d) { try { localStorage.setItem(KEY, d); } catch (e) { /* it stays removed */ } }
  /* a kept model in a few words */
  function words(d) { var b = F.box(d.part.o), u = UNIT[d.unit], n = d.part.holes.length; return [b.w, b.h, d.part.depth].map(function (v) { return fmt(v, u); }).join(' \u00d7 ') + ' ' + d.unit + (n ? n === 1 ? ', 1 hole' : ', ' + n + ' holes' : ''); }

  /* ---------- sizes ---------- */
  function set(key, text) {
    var n = parseFloat(String(text).replace(',', '.')), v = n * unit(), was = F.sizes(m.p).filter(function (s) { return s.key === key; })[0], r;
    m.why = '';
    if (was && was.v !== null && fmt(was.v) === String(n)) return false;   // the box holds what it showed: a rounded value is not taken for a new one
    r = F.change(m.p, key, v, m.keep);
    if (r.why) { m.why = r.why + (r.most ? ' The largest here is ' + +(r.most / unit()).toPrecision(4) + ' ' + m.unit + '.' : ''); m.bad++; return false; }
    m.hist.push(m.p); if (m.hist.length > 60) m.hist.shift();
    m.p = r.part; try { build(); } catch (e) { m.p = m.hist.pop(); build(); m.why = 'The model cannot be drawn with that size.'; m.bad++; return false; }
    return true;
  }
  function undo() { if (!m.hist.length) return; m.p = m.hist.pop(); m.why = ''; if (!lines().some(function (q) { return q.of === m.sel; })) m.sel = 'all'; build(); }
  function step(d) { var L = ['all'].concat(lines().map(function (q) { return q.of; })), i = L.indexOf(m.sel); m.sel = L[(i + d + L.length) % L.length]; m.why = ''; }
  function put(el, v) { el.value = v === null ? '' : fmt(v); }
  function sync() {
    var S = F.sizes(m.p), i, of = S.filter(function (s) { return s.of === m.sel; });
    $('pmUnit').value = m.unit;
    ['w', 'h', 'd'].forEach(function (k, j) { put($(['pmW', 'pmH', 'pmD'][j]), S[j].v); });
    $('pmName').textContent = m.sel === 'all' ? 'Whole model' : nameOf(m.sel); $('pmAll').hidden = m.sel !== 'all'; $('pmOne').hidden = m.sel === 'all';
    for (i = 0; i < 4; i++) {
      var on = m.sel !== 'all' && !!of[i], b = $('pmB' + i), el = $('pm' + i); b.hidden = !on; if (!on) continue;
      b.firstElementChild.textContent = of[i].name; el.setAttribute('data-size', of[i].key); put(el, of[i].v);
    }
    $('pmUndo').disabled = !m.hist.length; $('pmKeep').classList.toggle('on', m.keep); $('pmKeep').setAttribute('aria-pressed', m.keep ? 'true' : 'false');
    $('pmFront').classList.toggle('on', atFront()); $('pmFront').setAttribute('aria-pressed', atFront() ? 'true' : 'false');
    $('pmPhoto').hidden = !fits(); $('pmPhoto').classList.toggle('on', m.show); $('pmPhoto').setAttribute('aria-pressed', m.show ? 'true' : 'false');
  }
  function hint() { return m.p.depth ? 'Drag to turn the model. Tap a side or a hole to change its size.' : 'Type the depth. A photo taken straight on cannot show it, so measure it on the object.'; }
  /* what the line under the hint says, and whether it is a warning */
  function note() {
    if (m.why) return [m.why, true];
    if (m.keep) return ['The whole outline, holes included, grows or shrinks with the size you type. The depth stays as typed.', false];
    if (m.sel !== 'all') return ['A new length goes into the straight parts. Round corners and holes keep their size, and what lies beyond moves along.', false];
    if (!m.p.depth) return [m.said + 'One known length sets the width and the height. Correct them here if they are off.', false];
    return ['Volume ' + litres(F.volume(m.p)) + ', solid all through. A hollow object, such as a bottle or a box, comes out as a full block.', false];
  }

  /* ---------- the picture ---------- */
  function basis() {
    var ca = Math.cos(cam.az), sa = Math.sin(cam.az), ce = Math.cos(cam.el), se = Math.sin(cam.el);
    return { r: [-sa, ca, 0], u: [-se * ca, -se * sa, ce], d: [ce * ca, ce * sa, se] };
  }
  function view() {
    var b = m.box, D = m.p.depth || 0, B = basis(), s = cam.zoom * Math.min(cw / 1.32, ch / 1.3) / Math.hypot(b.w, b.h, D), c = [b.w / 2, D / 2, b.h / 2];
    return { B: B, s: s, D: D, c: c, ox: cw / 2 + cam.dx, oy: ch / 2 + cam.dy };
  }
  function at(V, x, y, z) {
    var a = x - V.c[0], b = y - V.c[1], c = z - V.c[2], B = V.B;
    return [V.ox + V.s * (a * B.r[0] + b * B.r[1]), V.oy - V.s * (a * B.u[0] + b * B.u[1] + c * B.u[2])];
  }
  function near(V) { return V.B.d[1] <= 0 ? 0 : V.D; }   // the flat face that looks this way: the front at depth 0, or the back
  /* the closed surface, filled with a depth buffer so that whatever lies in front hides what is behind */
  function solid(V, dpr) {
    var s = m.s, W = s.X, B = V.B, d = B.d, i, n = W.length / 3, k;
    rs = Math.min(dpr, 2, Math.sqrt(MAXPIX / (cw * ch))); var w = Math.max(1, Math.round(cw * rs)), h = Math.max(1, Math.round(ch * rs));
    if (!low) { low = document.createElement('canvas'); lx = low.getContext('2d'); }
    if (!buf || bw !== w || bh !== h) { bw = w; bh = h; low.width = w; low.height = h; buf = PIC.size(lx, w, h); } else PIC.clear();
    for (i = 0; i < n; i++) { var q = at(V, W[3 * i], W[3 * i + 1], W[3 * i + 2]); X[i] = q[0] * rs; Y[i] = q[1] * rs; Z[i] = (W[3 * i] - V.c[0]) * d[0] + (W[3 * i + 1] - V.c[1]) * d[1] + (W[3 * i + 2] - V.c[2]) * d[2]; }
    var L = [0.3 * B.r[0] + 0.6 * B.u[0] + 0.74 * d[0], 0.3 * B.r[1] + 0.6 * B.u[1] + 0.74 * d[1], 0.3 * B.r[2] + 0.6 * B.u[2] + 0.74 * d[2]];
    PIC.clip(null, 0);
    for (i = 0; i < s.tri.length; i += 3) {
      var a = s.tri[i], b = s.tri[i + 1], c = s.tri[i + 2], a3 = 3 * a, b3 = 3 * b, c3 = 3 * c, ux = W[b3] - W[a3], uy = W[b3 + 1] - W[a3 + 1], uz = W[b3 + 2] - W[a3 + 2], vx = W[c3] - W[a3], vy = W[c3 + 1] - W[a3 + 1], vz = W[c3 + 2] - W[a3 + 2];
      var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (!(l > 0) || nx * d[0] + ny * d[1] + nz * d[2] <= 0) continue;   // it looks away
      var sh = 0.5 + 0.5 * Math.max(0, (nx * L[0] + ny * L[1] + nz * L[2]) / l), f = s.face[i / 3], col = GREY, on = s.faces[f].of === m.sel ? 0.55 : 0; k = [0, 0, 0];
      for (var j = 0; j < 3; j++) k[j] = (col[j] + (BLUE[j] - col[j]) * on) * sh;
      PIC.flat(k[0], k[1], k[2], 255, f + 1); PIC.tri(X, Y, Z, a, b, c, null, 0, 0, 0);
    }
    PIC.outline(); PIC.marks(1, 0.45); PIC.show(lx);
  }
  function path(g, V, o, y) { P.sample(o, 72).forEach(function (q, i) { var s = at(V, q[0], y, q[1]); if (i) g.lineTo(s[0], s[1]); else g.moveTo(s[0], s[1]); }); g.closePath(); }
  /* The photo on the front face, cut to the outline and its holes. Nothing of the model can lie before that face, so it goes over the picture as it is. */
  function photo(g, V) {
    var q = m.pic, b = m.box, B = V.B; if (!q || !m.show || !(B.d[1] < -1e-3) || !fits()) return;
    g.save(); g.beginPath(); path(g, V, m.p.o, 0); m.p.holes.forEach(function (h) { path(g, V, h, 0); }); g.clip('evenodd');
    var kx = b.w / (q.box.x1 - q.box.x0), ky = b.h / (q.box.y1 - q.box.y0), O = at(V, 0, 0, b.h), e1 = [V.s * B.r[0] * kx, -V.s * B.u[0] * kx], e2 = [0, V.s * B.u[2] * ky];   // where a step right and a step down in the photo lead on the screen
    g.transform(e1[0], e1[1], e2[0], e2[1], O[0] - e1[0] * q.box.x0 - e2[0] * q.box.y0, O[1] - e1[1] * q.box.x0 - e2[1] * q.box.y0);
    for (var i = q.turns.length - 1; i >= 0; i--) { var t = q.turns[i]; g.translate(t.about[0], t.about[1]); g.rotate(t.by); g.translate(-t.about[0], -t.about[1]); }   // squaring up turned the outline: the photo turns with it
    try { g.drawImage(q.img, 0, 0, q.W, q.H); } catch (e) { /* the face stays grey */ }
    g.restore();
    var sh = Math.max(0, 0.35 - 0.35 * -B.d[1]); if (sh > 0.01) { g.save(); g.beginPath(); path(g, V, m.p.o, 0); m.p.holes.forEach(function (h) { path(g, V, h, 0); }); g.fillStyle = 'rgba(0,0,0,' + sh.toFixed(3) + ')'; g.fill('evenodd'); g.restore(); }
  }
  function pill(g, txt, x, y, col) {
    g.font = '600 13px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    var w = g.measureText(txt).width + 12; x = Math.max(w / 2 + 2, Math.min(cw - w / 2 - 2, x)); y = Math.max(13, Math.min(ch - 13, y));
    g.fillStyle = 'rgba(17,17,17,.88)'; g.fillRect(x - w / 2, y - 11, w, 22); g.fillStyle = col; g.fillText(txt, x, y + 0.5);
  }
  /* a size from a to b, drawn beside the model as on a drawing: off is the way it is set off */
  function dim(g, V, a, b, off, txt) {
    var A = at(V, a[0], a[1], a[2]), E = at(V, b[0], b[1], b[2]), a2 = at(V, a[0] + off[0], a[1] + off[1], a[2] + off[2]), b2 = at(V, b[0] + off[0], b[1] + off[1], b[2] + off[2]), l = Math.hypot(b2[0] - a2[0], b2[1] - a2[1]);
    if (l < 4) return;   // seen end on
    g.strokeStyle = 'rgba(255,255,255,.45)'; g.lineWidth = 1; g.beginPath(); g.moveTo(A[0], A[1]); g.lineTo(a2[0], a2[1]); g.moveTo(E[0], E[1]); g.lineTo(b2[0], b2[1]); g.stroke();
    var ux = (b2[0] - a2[0]) / l, uy = (b2[1] - a2[1]) / l;
    g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(a2[0], a2[1]); g.lineTo(b2[0], b2[1]);
    if (l > 18) [[a2, 1], [b2, -1]].forEach(function (q) { var p = q[0], s = 7 * q[1]; g.moveTo(p[0] + s * ux - 3 * uy, p[1] + s * uy + 3 * ux); g.lineTo(p[0], p[1]); g.lineTo(p[0] + s * ux + 3 * uy, p[1] + s * uy - 3 * ux); }); g.stroke();
    pill(g, txt, (a2[0] + b2[0]) / 2, (a2[1] + b2[1]) / 2 + (l < 60 ? 16 : 0), '#fff');   // a short one has its number under it
  }
  function draw(g, w, h, dpr) {
    if (!m) return;
    if (w !== cw || h !== ch) { cw = w; ch = h; }
    var V = view(), b = m.box, D = V.D, d = V.B.d, y0 = near(V), gap = 26 / V.s, xs = d[0] >= 0 ? b.w : 0, S = F.sizes(m.p), tag = null;
    solid(V, dpr);
    try { g.drawImage(low, 0, 0, cw, ch); } catch (e) { /* a page without pictures of its own still shows the lines */ }
    photo(g, V);
    g.lineJoin = 'round'; g.strokeStyle = 'rgba(20,24,30,.85)'; g.lineWidth = 1.5; g.beginPath(); path(g, V, m.p.o, y0); m.p.holes.forEach(function (o) { path(g, V, o, y0); }); g.stroke();
    /* the side or hole picked: its edge on the face that looks this way, and its size */
    if (m.sel !== 'all') lines().forEach(function (q) {
      if (q.of !== m.sel) return;
      var o = q.k < 0 ? q.o : { pts: [q.o.pts[q.k], q.o.pts[(q.k + 1) % q.o.pts.length]], sweep: [q.o.sweep[q.k], 0] }, R = P.sample(o, 72);
      g.beginPath(); R.forEach(function (c, i) { var s = at(V, c[0], y0, c[1]); if (i) g.lineTo(s[0], s[1]); else g.moveTo(s[0], s[1]); }); if (q.k < 0) g.closePath();
      g.strokeStyle = '#111'; g.lineWidth = 7; g.stroke(); g.strokeStyle = MARK; g.lineWidth = 3.5; g.stroke();
      var s0 = S.filter(function (s) { return s.of === m.sel; })[0], c = q.k < 0 ? F.middle(q.o) : R[R.length >> 1], c2 = q.k >= 0 && R.length === 2 ? [(R[0][0] + R[1][0]) / 2, (R[0][1] + R[1][1]) / 2] : c, t = at(V, c2[0], y0, c2[1]), up = q.k < 0 ? V.s * V.B.u[2] * F.box(q.o).h / 2 + 18 : 18;
      tag = [(s0.name === 'Radius' ? 'R ' : s0.name === 'Diameter' ? '\u00d8 ' : '') + withUnit(s0.v), t[0], t[1] - up];
    });
    dim(g, V, [0, y0, 0], [b.w, y0, 0], [0, 0, -gap], withUnit(b.w));
    dim(g, V, [b.w - xs, y0, 0], [b.w - xs, y0, b.h], [xs ? -gap : gap, 0, 0], withUnit(b.h));
    if (D) dim(g, V, [xs, 0, 0], [xs, D, 0], [0, 0, -gap], withUnit(D));
    if (tag) pill(g, tag[0], tag[1], tag[2], MARK);
  }

  /* ---------- fingers ---------- */
  function keys() { return Object.keys(ptr); }
  function two() { var k = keys(), a = ptr[k[0]], b = ptr[k[1]]; return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, d: Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1])) }; }
  /* a finger more or less: what those on the picture do from here on */
  function grip() { var k = keys(), a = ptr[k[0]]; if (k.length > 1) { gest = two(); gest.two = true; } else gest = k.length ? { x: a[0], y: a[1], x0: a[0], y0: a[1] } : null; if (gest) gest.moved = true; }
  /* held: a size was refused as this finger went down, so its tap only makes room for the reason */
  function down(id, x, y, held) { ptr[id] = [x, y]; if (keys().length === 1) gest = { x: x, y: y, x0: x, y0: y, moved: false, held: held }; else grip(); }
  /* true when the picture has to be drawn again */
  function move(id, x, y) {
    if (!ptr[id] || !gest) return false;
    ptr[id] = [x, y];
    if (gest.two) {
      if (keys().length < 2) return false;
      var t = two(), z = Math.max(0.4, Math.min(12, cam.zoom * t.d / gest.d)), k = z / cam.zoom; cam.zoom = z;
      cam.dx = t.x - cw / 2 - (gest.x - cw / 2 - cam.dx) * k; cam.dy = t.y - ch / 2 - (gest.y - ch / 2 - cam.dy) * k; gest.x = t.x; gest.y = t.y; gest.d = t.d; return true;
    }
    if (!gest.moved && Math.hypot(x - gest.x0, y - gest.y0) < 6) return false;
    gest.moved = true; cam.az -= (x - gest.x) * 0.0095; cam.el = Math.max(-1.45, Math.min(1.45, cam.el + (y - gest.y) * 0.0095)); gest.x = x; gest.y = y;
    return true;
  }
  /* true when the words under the picture have to follow */
  function up(id) {
    if (!ptr[id]) return false;
    var q = gest; delete ptr[id];
    grip(); if (gest) return false;
    if (q && !q.moved && !q.held) { m.sel = pick(q.x0, q.y0); m.why = ''; }
    return true;
  }
  function cancel() { ptr = {}; gest = null; }
  function wheel(x, y, by) { var z = Math.max(0.4, Math.min(12, cam.zoom * by)), k = z / cam.zoom; cam.zoom = z; cam.dx = x - cw / 2 - (x - cw / 2 - cam.dx) * k; cam.dy = y - ch / 2 - (y - ch / 2 - cam.dy) * k; }
  /* what a tap means: the wall under the finger, or on a flat face and beside the model the side or hole whose edge is close by */
  function pick(x, y) {
    var V = view(), i = Math.floor(y * rs) * bw + Math.floor(x * rs), f = buf && x >= 0 && y >= 0 && x < cw && y < ch ? buf.idb[i] : 0, of = f ? m.s.faces[f - 1].of : '', best = 26, out = 'all';
    if (/^(side|hole)/.test(of)) return of;
    lines().forEach(function (q) {
      var o = q.k < 0 ? q.o : { pts: [q.o.pts[q.k], q.o.pts[(q.k + 1) % q.o.pts.length]], sweep: [q.o.sweep[q.k], 0] }, R = P.sample(o, 48).map(function (c) { return at(V, c[0], near(V), c[1]); });
      for (var j = 0; j + 1 < R.length + (q.k < 0 ? 1 : 0); j++) {
        var a = R[j], b = R[(j + 1) % R.length], dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy, t = l > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l)) : 0, e = Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
        if (e < best) { best = e; out = q.of; }
      }
      if (q.k < 0 && F.inside(R, x, y)) { best = 0; out = q.of; }
    });
    return out;
  }

  /* A number still being typed is taken before anything else happens. True when it was refused just then, on this very tap: the tap then does no
     more, so that the reason can be read. The browser may take the number itself as the finger goes down, before the tap arrives. */
  function refused() {
    var a = document.activeElement, r; if (a && a.blur && /^(INPUT|SELECT)$/.test(a.tagName) && $('phModel').contains(a)) a.blur();
    r = m.bad !== m.seen; m.seen = m.bad; return r;
  }
  function bind() {
    if (!F || !P || !PIC || !$('phModel')) return;
    [['pmW', 'w'], ['pmH', 'h'], ['pmD', 'd']].forEach(function (q) { $(q[0]).setAttribute('data-size', q[1]); });
    ['pmW', 'pmH', 'pmD', 'pm0', 'pm1', 'pm2', 'pm3'].forEach(function (id) {
      var el = $(id);
      el.addEventListener('change', function () { if (!m) return; set(el.getAttribute('data-size'), el.value); if (m.why) sync(); after(); });
      el.addEventListener('focus', function () { try { el.select(); } catch (e) { /* the number stays, the finger sets the place */ } });
      el.addEventListener('keydown', function (e) { if (e.key === 'Enter') el.blur(); });
    });
    $('pmUnit').addEventListener('change', function () { if (!m) return; m.unit = this.value; m.why = ''; after(); });
    $('photo').addEventListener('pointerdown', function () { if (m) m.seen = m.bad; }, true);
    var ACT = { pmPrev: function () { step(-1); }, pmNext: function () { step(1); }, pmUndo: undo, pmKeep: function () { m.keep = !m.keep; m.why = ''; }, pmFront: function () { home(atFront() ? START : FRONT); }, pmPhoto: function () { m.show = !m.show; } };
    Object.keys(ACT).forEach(function (id) { $(id).addEventListener('click', function () {
      if (!m) return; if (!refused()) ACT[id](); after();
    }); });
  }
  if (typeof document !== 'undefined') { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind(); }
  return { start: start, stop: stop, resume: resume, save: save, saved: saved, drop: drop, putBack: putBack, words: words, sync: sync, hint: hint, note: note, draw: draw, down: down, move: move, up: up, cancel: cancel, wheel: wheel, refused: refused, shape: shape, pick: pick, set: set, cam: cam, state: function () { return m; }, sizeText: withUnit, screen: function (x, y, z) { return at(view(), x, y, z); }, buffers: function () { return buf; } };
})();
