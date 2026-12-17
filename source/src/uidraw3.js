/* FEM Sketch, Draw in 3D: a pad to sketch on with a finger. Each stroke is cleaned into straight lines and arcs of circles,
   the drawing is read as a box, a sphere or an ellipsoid, and after the sizes are set it is handed to the solids screen. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var NAMES = { box: 'a box', sphere: 'a sphere', ellipsoid: 'an ellipsoid' }, KINDS = ['box', 'sphere', 'ellipsoid'];
  var START = { box: { x: 1, y: 0.5, z: 0.5 }, sphere: { x: 1, y: 1, z: 1 }, ellipsoid: { x: 1, y: 0.5, z: 0.5 } };
  var NUMBER = 'Type every size as a number in metres, with a point for decimals, such as 0.5.';
  var LIMITS = 'Every size has to be between 10 mm and 100 m. The longest side can be at most 20 times the shortest for a box, and 5 times for an ellipsoid.';
  var ui = { on: false, step: 1, strokes: [], raw: [], cur: null, pid: null, guess: null, pick: '', kind: 'box', dims: null, from: '', ratio: null, keep: true, edit: false };
  var cv, ctx, W = 0, H = 0;

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function css(name, fallback) { try { var v = getComputedStyle($('app') || document.documentElement).getPropertyValue(name); return (v && v.trim()) || fallback; } catch (e) { return fallback; } }
  function show(v) { return String(+(+v).toPrecision(4)); }

  function mount() {
    var el = document.createElement('div'); el.id = 'draw3'; el.hidden = true; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Draw in 3D');
    var seg = KINDS.map(function (k) { return '<button data-d3k="' + k + '">' + k.charAt(0).toUpperCase() + k.slice(1) + '</button>'; }).join('');
    el.innerHTML = '<div class="head"><h2 id="d3Title">Draw in 3D</h2><button class="btn" id="bD3Close">Close</button></div>' +
      '<div class="step" id="d3Step1"><p class="hint">Sketch a box, a ball or an egg shape with your finger. Shaky lines are made straight, and curves become arcs of circles.</p>' +
      '<div id="d3Pad"><canvas id="cvD3" role="img" aria-label="Sketch pad"></canvas><div id="d3Empty">Draw here</div></div>' +
      '<div class="orow"><span class="lab" id="d3Said" role="status" aria-live="polite">Draw a shape, or pick one.</span></div>' +
      '<div class="orow"><div class="seg" role="group" aria-label="The shape to build" id="d3Kind">' + seg + '</div><button class="chip" id="bD3Undo">Undo</button><button class="chip" id="bD3Clear">Clear</button></div>' +
      '<div class="btnrow"><button class="btn primary" id="bD3Next">Next: sizes</button></div></div>' +
      '<div class="step" id="d3Step2" hidden><div id="d3Sizes"><canvas id="cvD3P" role="img" aria-label="Picture of the shape with its sizes"></canvas><div id="d3Fields"></div>' +
      '<label class="switch"><span>Keep the proportions of the sketch</span><input id="swD3Keep" type="checkbox" checked></label><p id="d3Err" role="alert"></p>' +
      '<p class="hint">X runs across, Y into the picture and Z up. You can change the sizes again later under Examples and values.</p></div>' +
      '<div class="btnrow"><button class="btn" id="bD3Back">Back</button><button class="btn primary" id="bD3Build">Build it</button></div></div>';
    document.body.appendChild(el);
    cv = $('cvD3'); ctx = cv.getContext('2d');
  }

  /* ---------- the pad ---------- */
  function resize() {
    if (!ui.on || ui.step !== 1) return;
    var r = $('d3Pad').getBoundingClientRect(), dpr = Math.min(3, window.devicePixelRatio || 1), w0 = W, h0 = H;
    W = Math.max(1, Math.round(r.width)); H = Math.max(1, Math.round(r.height));
    if (ui.raw.length && w0 > 1 && h0 > 1 && (w0 !== W || h0 !== H)) refit(w0, h0);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); draw();
  }
  /* the phone was turned or the window changed: the drawing moves with the middle of the pad and shrinks if it has to */
  function refit(w0, h0) {
    var f = Math.min(1, W / w0, H / h0);
    ui.raw = ui.raw.map(function (s) { return s.map(function (q) { return [W / 2 + (q[0] - w0 / 2) * f, H / 2 + (q[1] - h0 / 2) * f]; }); });
    ui.strokes = ui.raw.map(function (s) { return FEMShape.clean(s); });
    ui.cur = null; ui.pid = null; read();
  }
  function trace(p) { ctx.beginPath(); ctx.moveTo(p[0][0], p[0][1]); for (var i = 1; i < p.length; i++) ctx.lineTo(p[i][0], p[i][1]); ctx.stroke(); }
  function draw() {
    if (!ctx) return;
    ctx.clearRect(0, 0, W, H); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = css('--accent', '#2563eb'); ctx.lineWidth = 3;
    ui.strokes.forEach(function (s) { s.forEach(function (m) { trace(FEMShape.path(m)); }); });
    if (ui.cur && ui.cur.length > 1) { ctx.strokeStyle = css('--muted', '#6b7280'); ctx.lineWidth = 2; trace(ui.cur); }
    $('d3Empty').hidden = !!(ui.strokes.length || ui.cur);
  }
  function at(e) { var r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  function down(e) {
    if (e.button !== undefined && e.button > 0) return;
    if (ui.pid !== null && e.isPrimary !== true) return;   // a second finger while the first is drawing
    ui.pid = e.pointerId; ui.cur = [at(e)];
    try { cv.setPointerCapture(e.pointerId); } catch (x) { /* older browsers */ }
    if (e.cancelable) e.preventDefault(); draw();
  }
  function move(e) {
    if (e.pointerId !== ui.pid || !ui.cur) return;
    var list = e.getCoalescedEvents ? e.getCoalescedEvents() : null; if (!list || !list.length) list = [e];
    for (var i = 0; i < list.length; i++) { var p = at(list[i]), q = ui.cur[ui.cur.length - 1]; if (Math.hypot(p[0] - q[0], p[1] - q[1]) >= 1) ui.cur.push(p); }
    draw();
  }
  function up(e) {
    if (e.pointerId !== ui.pid) return;
    var pts = ui.cur; ui.pid = null; ui.cur = null;
    if (e.type === 'pointercancel' || !pts) { draw(); return; }
    stroke(pts);
  }
  /* one finished stroke, as [x, y] points on the pad */
  function stroke(pts) {
    var pieces = FEMShape.clean(pts);
    if (pieces.length) { ui.strokes.push(pieces); ui.raw.push(pts); }
    read(); draw();
    return pieces.length;
  }
  /* what the drawing is taken for, and what the page says about it */
  function read() {
    var all = []; ui.strokes.forEach(function (s) { s.forEach(function (m) { all.push(m); }); });
    ui.guess = all.length ? FEMShape.guess(all) : null;
    ui.kind = ui.pick || (ui.guess ? ui.guess.k : ui.kind);
    var said = 'Draw a shape, or pick one.';
    if (ui.guess && !ui.pick) said = (ui.guess.sure ? 'This looks like ' : 'My best guess is ') + NAMES[ui.guess.k] + '. Tap another shape if that is wrong.';
    else if (ui.guess) said = ui.guess.k === ui.pick ? 'You picked ' + NAMES[ui.pick] + ', which is also how I read the sketch.' : 'The sketch looks like ' + NAMES[ui.guess.k] + ' to me, but you picked ' + NAMES[ui.pick] + ', so that is what I will build.';
    else if (ui.pick) said = 'You picked ' + NAMES[ui.pick] + '. A sketch would set its proportions.';
    $('d3Said').textContent = said;
    Array.prototype.forEach.call(document.querySelectorAll('[data-d3k]'), function (b) { b.classList.toggle('on', (ui.guess || ui.pick) && b.getAttribute('data-d3k') === ui.kind); });
    $('bD3Undo').disabled = !ui.strokes.length; $('bD3Clear').disabled = !ui.strokes.length;
    $('bD3Next').disabled = !(ui.guess || ui.pick);
  }
  function pick(k) { if (KINDS.indexOf(k) < 0) return; ui.pick = k; read(); }
  function undo() { ui.strokes.pop(); ui.raw.pop(); read(); draw(); }
  function clear() { ui.strokes = []; ui.raw = []; ui.pick = ''; read(); draw(); }

  /* ---------- the sizes ---------- */
  function fields() {
    var d = ui.dims, rows = ui.kind === 'sphere' ? [['x', 'Diameter']] : [['x', 'Width, along X'], ['y', 'Depth, along Y'], ['z', 'Height, along Z']];
    $('d3Fields').innerHTML = rows.map(function (r) {
      return '<label class="field"><span>' + esc(r[1]) + '</span><input data-d3s="' + r[0] + '" type="number" inputmode="decimal" step="any" min="0" value="' + show(d[r[0]]) + '"><span class="u">m</span></label>';
    }).join('');
    $('swD3Keep').parentNode.hidden = ui.kind === 'sphere';
  }
  function typed(ax, text) {
    var v = parseFloat(text), d = ui.dims;
    if (!isFinite(v)) { $('bD3Build').disabled = true; $('d3Err').textContent = ''; return; }   // half typed: the message waits until the field is left
    if (!(v > 0)) { check(); return; }
    if (ui.kind === 'sphere') d.x = d.y = d.z = v;
    else if (ui.keep && ui.ratio && ui.ratio[ax] > 0) { var f = v / ui.ratio[ax]; ['x', 'y', 'z'].forEach(function (a) { d[a] = a === ax ? v : +(ui.ratio[a] * f).toPrecision(4); }); }
    else { d[ax] = v; ui.ratio = { x: d.x, y: d.y, z: d.z }; }
    Array.prototype.forEach.call(document.querySelectorAll('[data-d3s]'), function (i) { var a = i.getAttribute('data-d3s'); if (a !== ax) i.value = show(d[a]); });
    check(); picture();
  }
  function wanted() { var d = ui.dims; return { k: ui.kind, x: d.x, y: d.y, z: d.z }; }
  function check() {
    var bad = false, low = false;
    Array.prototype.forEach.call(document.querySelectorAll('[data-d3s]'), function (i) { var v = parseFloat(i.value); if (!isFinite(v)) bad = true; else if (!(v > 0)) low = true; });
    var good = !bad && !low && !!FEMSX.ownShape(wanted());
    $('d3Err').textContent = good ? '' : bad ? NUMBER : LIMITS; $('bD3Build').disabled = !good;
    return good;
  }
  /* a small picture of the shape that shows which size is which */
  function picture() {
    var c = $('cvD3P'), g = c.getContext('2d'), r = c.getBoundingClientRect(), dpr = Math.min(3, window.devicePixelRatio || 1), w = Math.max(1, Math.round(r.width)) || 300, h = Math.max(1, Math.round(r.height)) || 170, d = ui.dims;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    var sk = 0.35, ex = d.x + sk * d.y, ez = d.z + sk * d.y, s = Math.min((w - 150) / ex, (h - 44) / ez); if (!(s > 0)) return;
    var x0 = (w - ex * s) / 2, z0 = (h + ez * s) / 2, X = d.x * s, Z = d.z * s, Y = sk * d.y * s;
    g.strokeStyle = css('--accent', '#2563eb'); g.fillStyle = css('--muted', '#6b7280'); g.lineWidth = 2; g.lineJoin = 'round'; g.font = '13px system-ui, sans-serif';
    function line(a) { g.beginPath(); g.moveTo(a[0], a[1]); for (var i = 2; i < a.length; i += 2) g.lineTo(a[i], a[i + 1]); g.stroke(); }
    if (ui.kind === 'box') {
      g.strokeRect(x0, z0 - Z, X, Z);
      line([x0, z0 - Z, x0 + Y, z0 - Z - Y, x0 + X + Y, z0 - Z - Y, x0 + X + Y, z0 - Y, x0 + X, z0]); line([x0 + X, z0 - Z, x0 + X + Y, z0 - Z - Y]);
      g.textAlign = 'center'; g.fillText('X ' + show(d.x) + ' m', x0 + X / 2, z0 + 16);
      g.textAlign = 'right'; g.fillText('Z ' + show(d.z) + ' m', x0 - 6, z0 - Z / 2 + 4);
      g.textAlign = 'left'; g.fillText('Y ' + show(d.y) + ' m', x0 + X + Y / 2 + 8, z0 - Y / 2 + 4);
    } else {
      var cx = w / 2, cz = h / 2, a = d.x * (h - 44) / Math.max(d.x * (h - 44) / (w - 150), d.z) / 2, b = a * d.z / d.x, e = Math.min(b * 0.9, a * d.y / d.x * sk);
      g.beginPath(); g.ellipse(cx, cz, a, b, 0, 0, 2 * Math.PI); g.stroke();
      g.lineWidth = 1; g.beginPath(); g.ellipse(cx, cz, a, e, 0, 0, 2 * Math.PI); g.stroke();
      g.textAlign = 'center'; g.fillText(ui.kind === 'sphere' ? 'Diameter ' + show(d.x) + ' m' : 'X ' + show(d.x) + ' m, Y ' + show(d.y) + ' m', cx, cz + b + 16);
      if (ui.kind !== 'sphere') { g.textAlign = 'right'; g.fillText('Z ' + show(d.z) + ' m', cx - a - 6, cz + 4); }
    }
  }
  function step(n) {
    ui.step = n; ui.cur = null; ui.pid = null; $('d3Step1').hidden = n !== 1; $('d3Step2').hidden = n !== 2;
    $('d3Title').textContent = n === 1 ? 'Draw in 3D' : 'Sizes of ' + (ui.kind === 'box' ? 'the box' : ui.kind === 'sphere' ? 'the sphere' : 'the ellipsoid');
    $('bD3Back').textContent = ui.edit && !ui.strokes.length ? 'Draw again' : 'Back';
    if (n === 1) { resize(); read(); } else { fields(); check(); picture(); }
  }
  function next() {
    if (!(ui.guess || ui.pick)) return;
    // the sizes are worked out again only when the drawing or the kind of shape has changed, so typed sizes survive a look back
    var g = ui.guess, from = ui.kind + '|' + (g ? JSON.stringify(g.dims[ui.kind]) : '');
    if (!ui.dims || ui.from !== from) {
      ui.dims = g ? FEMShape.sizes(ui.kind, g.dims[ui.kind], 1) : { x: START[ui.kind].x, y: START[ui.kind].y, z: START[ui.kind].z };
      ui.ratio = { x: ui.dims.x, y: ui.dims.y, z: ui.dims.z };
    }
    ui.from = from; step(2);
  }
  function build() {
    if (!check() || !window.FEMSketchS) return false;
    var p = wanted(); close();
    return window.FEMSketchS.own(p);
  }

  /* ---------- opening and closing ---------- */
  function shut(sel) { var b = $('backdrop'); if (b && !b.hidden) b.click(); }
  function open(how) {
    if (!cv) return;
    shut(); ui.on = true; $('draw3').hidden = false;
    var have = how === 'edit' && window.FEMSketchS && window.FEMSketchS.shape();
    ui.strokes = []; ui.raw = []; ui.cur = null; ui.pid = null; ui.pick = ''; ui.guess = null; ui.dims = null; ui.ratio = null; ui.from = '';
    ui.edit = !!have; ui.keep = !have; $('swD3Keep').checked = ui.keep;
    if (have) { ui.kind = have.k; ui.pick = have.k; ui.dims = { x: have.x, y: have.y, z: have.z }; ui.ratio = { x: have.x, y: have.y, z: have.z }; ui.from = have.k + '|'; step(2); }
    else { ui.kind = 'box'; step(1); }
  }
  function close() { if (!ui.on) return; ui.on = false; ui.cur = null; ui.pid = null; $('draw3').hidden = true; }

  function init() {
    if (!window.FEMShape || !window.FEMSX || !window.FEMSketchS || !$('app')) return;
    mount();
    cv.addEventListener('pointerdown', down); cv.addEventListener('pointermove', move);
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('lostpointercapture', function (e) { if (e.pointerId === ui.pid) { var pts = ui.cur; ui.pid = null; ui.cur = null; if (pts && pts.length > 1) stroke(pts); else draw(); } });
    ['touchstart', 'touchmove'].forEach(function (n) { cv.addEventListener(n, function (e) { if (e.cancelable) e.preventDefault(); }, { passive: false }); });
    $('bD3Close').addEventListener('click', close);
    $('bD3Undo').addEventListener('click', undo); $('bD3Clear').addEventListener('click', clear);
    $('d3Kind').addEventListener('click', function (e) { var b = e.target.closest ? e.target.closest('[data-d3k]') : null; if (b) pick(b.getAttribute('data-d3k')); });
    $('bD3Next').addEventListener('click', next);
    $('bD3Back').addEventListener('click', function () { step(1); });
    $('bD3Build').addEventListener('click', build);
    $('d3Fields').addEventListener('input', function (e) { var a = e.target && e.target.getAttribute && e.target.getAttribute('data-d3s'); if (a) typed(a, e.target.value); });
    $('d3Fields').addEventListener('change', check);
    $('d3Fields').addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target && e.target.blur) e.target.blur(); });
    $('d3Fields').addEventListener('focusin', function (e) { var t = e.target; if (t && t.scrollIntoView) setTimeout(function () { try { t.scrollIntoView({ block: 'center' }); } catch (x) { /* older browsers */ } }, 300); });
    $('swD3Keep').addEventListener('change', function () { ui.keep = $('swD3Keep').checked; if (ui.keep && ui.dims) ui.ratio = { x: ui.dims.x, y: ui.dims.y, z: ui.dims.z }; });
    Array.prototype.forEach.call(document.querySelectorAll('[data-d3]'), function (b) { b.addEventListener('click', function () { open(b.getAttribute('data-d3')); }); });
    window.addEventListener('resize', function () { if (ui.on) { if (ui.step === 1) resize(); else picture(); } });
  }
  window.FEMDraw3 = { ui: ui, open: open, close: close, stroke: stroke, pick: pick, undo: undo, clear: clear, next: next, back: function () { step(1); }, typed: typed, build: build };
  try { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init(); }
  catch (e) { /* the rest of the app works without the pad */ }
})();
