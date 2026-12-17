/* FEM Sketch, Add 3D: pick a box, a cylinder, a sphere or an ellipsoid, type its sizes, and hand it to the solids screen. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var KINDS = ['box', 'cylinder', 'sphere', 'ellipsoid'];
  var START = { box: { x: 1, y: 0.5, z: 0.5 }, cylinder: { x: 0.5, y: 0.5, z: 1 }, sphere: { x: 1, y: 1, z: 1 }, ellipsoid: { x: 1, y: 0.5, z: 0.5 } };
  var WHOLE = [['x', 'Width, along X'], ['y', 'Depth, along Y'], ['z', 'Height, along Z']];
  var ROWS = { box: WHOLE, cylinder: [['x', 'Diameter'], ['z', 'Height, along Z']], sphere: [['x', 'Diameter']], ellipsoid: WHOLE };
  var ICON = {
    box: '<path d="M8 18v22h24V18zM8 18l8-8h24l-8 8M40 10v22l-8 8"/>',
    cylinder: '<ellipse cx="24" cy="12" rx="13" ry="5"/><path d="M11 12v24c0 2.8 5.8 5 13 5s13-2.2 13-5V12"/>',
    sphere: '<circle cx="24" cy="24" r="16"/><ellipse cx="24" cy="24" rx="16" ry="5.5"/>',
    ellipsoid: '<ellipse cx="24" cy="24" rx="20" ry="11"/><ellipse cx="24" cy="24" rx="20" ry="4"/>' };
  var NUMBER = 'Type every size as a number in metres, with a point for decimals, such as 0.5.';
  var LIMITS = 'Every size has to be between 10 mm and 100 m. The longest size can be at most 20 times the shortest for a box, 10 times for a cylinder and 5 times for an ellipsoid.';
  var ui = { on: false, step: 1, kind: 'box', dims: null, ratio: null, keep: false, edit: false, typed: {} };

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function css(name, fallback) { try { var v = getComputedStyle($('app') || document.documentElement).getPropertyValue(name); return (v && v.trim()) || fallback; } catch (e) { return fallback; } }
  function show(v) { return String(+(+v).toPrecision(6)); }
  function copy(d) { return { x: d.x, y: d.y, z: d.z }; }
  function title(k) { return k.charAt(0).toUpperCase() + k.slice(1); }

  function mount() {
    var el = document.createElement('div'); el.id = 'add3'; el.hidden = true; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Add a 3D shape');
    var kinds = KINDS.map(function (k) { return '<button class="btn" data-a3k="' + k + '"><svg viewBox="0 0 48 48" aria-hidden="true">' + ICON[k] + '</svg><span>' + title(k) + '</span></button>'; }).join('');
    el.innerHTML = '<div class="head"><h2 id="a3Title">Add a 3D shape</h2><button class="btn" id="bA3Close">Close</button></div>' +
      '<div class="step" id="a3Step1"><p class="hint">Pick a shape. You set its sizes next, then hold it, load it and solve it.</p>' +
      '<div id="a3Kinds" role="group" aria-label="The shape to add">' + kinds + '</div></div>' +
      '<div class="step" id="a3Step2" hidden><div id="a3Sizes"><canvas id="cvA3" role="img" aria-label="Picture of the shape with its sizes"></canvas><div id="a3Fields"></div>' +
      '<label class="switch"><span>Keep the proportions</span><input id="swA3Keep" type="checkbox"></label><p id="a3Err" role="alert"></p>' +
      '<p class="hint">X runs across, Y into the picture and Z up. You can change the sizes again later under Examples and values.</p></div>' +
      '<div class="btnrow"><button class="btn" id="bA3Back">Back</button><button class="btn primary" id="bA3Build">Build it</button></div></div>';
    document.body.appendChild(el);
  }

  /* ---------- the sizes ---------- */
  function fields() {
    var d = ui.dims;
    $('a3Fields').innerHTML = ROWS[ui.kind].map(function (r) {
      return '<label class="field"><span>' + esc(r[1]) + '</span><input data-a3s="' + r[0] + '" type="number" inputmode="decimal" step="any" min="0" value="' + show(d[r[0]]) + '"><span class="u">m</span></label>';
    }).join('');
    $('swA3Keep').parentNode.hidden = ui.kind === 'sphere';
  }
  function typed(ax, text) {
    var v = parseFloat(text), d = ui.dims;
    if (!isFinite(v)) { $('bA3Build').disabled = true; $('a3Err').textContent = ''; return; }   // half typed: the message waits until the field is left
    if (!(v > 0)) { check(); return; }
    if (ui.kind === 'sphere') d.x = d.y = d.z = v;
    else if (ui.keep && ui.ratio && ui.ratio[ax] > 0) {
      var f = v / ui.ratio[ax]; ['x', 'y', 'z'].forEach(function (a) { d[a] = a === ax ? v : +(ui.ratio[a] * f).toPrecision(6); });
      if (ui.kind === 'cylinder') d.y = d.x;
      Array.prototype.forEach.call(document.querySelectorAll('[data-a3s]'), function (i) { var a = i.getAttribute('data-a3s'); if (a !== ax) i.value = show(d[a]); });   // the other sizes follow
    }
    else { d[ax] = v; if (ui.kind === 'cylinder') d.y = d.x; ui.ratio = copy(d); }
    check(); picture();
  }
  function wanted() { var d = ui.dims; return { k: ui.kind, x: d.x, y: d.y, z: d.z }; }
  function check() {
    var bad = false, low = false;
    Array.prototype.forEach.call(document.querySelectorAll('[data-a3s]'), function (i) { var v = parseFloat(i.value); if (!isFinite(v)) bad = true; else if (!(v > 0)) low = true; });
    var good = !bad && !low && !!FEMSX.ownShape(wanted());
    $('a3Err').textContent = good ? '' : bad ? NUMBER : LIMITS; $('bA3Build').disabled = !good;
    return good;
  }
  /* a small picture of the shape that shows which size is which */
  function picture() {
    var c = $('cvA3'), g = c.getContext('2d'), r = c.getBoundingClientRect(), dpr = Math.min(3, window.devicePixelRatio || 1), w = Math.round(r.width) || 300, h = Math.round(r.height) || 170, d = ui.dims;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    var sk = 0.35, ex = d.x + sk * d.y, ez = d.z + sk * d.y, s = Math.min((w - 150) / ex, (h - 44) / ez); if (!(s > 0)) return;
    var x0 = (w - ex * s) / 2, z0 = (h + ez * s) / 2, X = d.x * s, Z = d.z * s, Y = sk * d.y * s, cx = w / 2, cz = h / 2;
    g.strokeStyle = css('--accent', '#2563eb'); g.fillStyle = css('--muted', '#6b7280'); g.lineWidth = 2; g.lineJoin = 'round'; g.font = '13px system-ui, sans-serif';
    function line(a) { g.beginPath(); g.moveTo(a[0], a[1]); for (var i = 2; i < a.length; i += 2) g.lineTo(a[i], a[i + 1]); g.stroke(); }
    function oval(x, y, a, b, from, to) { g.beginPath(); g.ellipse(x, y, a, b, 0, from, to); g.stroke(); }
    if (ui.kind === 'box') {
      g.strokeRect(x0, z0 - Z, X, Z);
      line([x0, z0 - Z, x0 + Y, z0 - Z - Y, x0 + X + Y, z0 - Z - Y, x0 + X + Y, z0 - Y, x0 + X, z0]); line([x0 + X, z0 - Z, x0 + X + Y, z0 - Z - Y]);
      g.textAlign = 'center'; g.fillText('X ' + show(d.x) + ' m', x0 + X / 2, z0 + 16);
      g.textAlign = 'right'; g.fillText('Z ' + show(d.z) + ' m', x0 - 6, z0 - Z / 2 + 4);
      g.textAlign = 'left'; g.fillText('Y ' + show(d.y) + ' m', x0 + X + Y / 2 + 8, z0 - Y / 2 + 4);
    } else if (ui.kind === 'cylinder') {
      var q = Math.min((w - 150) / d.x, (h - 44) / (d.z + sk * d.x)), ra = d.x * q / 2, rb = sk * ra, top = cz - d.z * q / 2, bot = cz + d.z * q / 2;
      oval(cx, top, ra, rb, 0, 2 * Math.PI); oval(cx, bot, ra, rb, 0, Math.PI); line([cx - ra, top, cx - ra, bot]); line([cx + ra, top, cx + ra, bot]);
      g.textAlign = 'center'; g.fillText('Diameter ' + show(d.x) + ' m', cx, bot + rb + 16);
      g.textAlign = 'right'; g.fillText('Z ' + show(d.z) + ' m', cx - ra - 6, cz + 4);
    } else {
      var a = d.x * (h - 44) / Math.max(d.x * (h - 44) / (w - 150), d.z) / 2, b = a * d.z / d.x, e = Math.min(b * 0.9, a * d.y / d.x * sk);
      oval(cx, cz, a, b, 0, 2 * Math.PI); g.lineWidth = 1; oval(cx, cz, a, e, 0, 2 * Math.PI);
      g.textAlign = 'center'; g.fillText(ui.kind === 'sphere' ? 'Diameter ' + show(d.x) + ' m' : 'X ' + show(d.x) + ' m, Y ' + show(d.y) + ' m', cx, cz + b + 16);
      if (ui.kind !== 'sphere') { g.textAlign = 'right'; g.fillText('Z ' + show(d.z) + ' m', cx - a - 6, cz + 4); }
    }
  }

  /* ---------- the two steps ---------- */
  function step(n) {
    ui.step = n; $('a3Step1').hidden = n !== 1; $('a3Step2').hidden = n !== 2;
    $('a3Title').textContent = n === 1 ? 'Add a 3D shape' : 'Sizes of the ' + ui.kind;
    $('bA3Back').textContent = ui.edit ? 'Other shape' : 'Back';
    Array.prototype.forEach.call(document.querySelectorAll('[data-a3k]'), function (b) { b.classList.toggle('on', !!ui.dims && b.getAttribute('data-a3k') === ui.kind); });
    if (n === 2) { fields(); check(); picture(); }
  }
  /* a tap on a shape goes straight to its sizes; sizes typed for it earlier in this visit are still there */
  function pick(k) {
    if (KINDS.indexOf(k) < 0) return;
    ui.kind = k; ui.dims = ui.typed[k] || (ui.typed[k] = copy(START[k])); ui.ratio = copy(ui.dims); step(2);
  }
  function build() {
    if (!check() || !window.FEMSketchS) return false;
    var p = wanted(); close();
    return window.FEMSketchS.own(p);
  }

  /* ---------- opening and closing ---------- */
  function shut() { var b = $('backdrop'); if (b && !b.hidden) b.click(); }
  function open(how) {
    if (!$('add3')) return;
    shut(); ui.on = true; $('add3').hidden = false;
    var have = how === 'edit' && window.FEMSketchS && window.FEMSketchS.shape();
    ui.typed = {}; ui.dims = null; ui.ratio = null; ui.edit = !!have; ui.keep = false; $('swA3Keep').checked = false;
    if (have) { ui.typed[have.k] = copy(have); pick(have.k); } else { ui.kind = 'box'; step(1); }
  }
  function close() { if (!ui.on) return; ui.on = false; $('add3').hidden = true; }

  function init() {
    if (!window.FEMSX || !window.FEMSketchS || !$('app')) return;
    mount();
    $('bA3Close').addEventListener('click', close);
    $('a3Kinds').addEventListener('click', function (e) { var b = e.target.closest ? e.target.closest('[data-a3k]') : null; if (b) pick(b.getAttribute('data-a3k')); });
    $('bA3Back').addEventListener('click', function () { step(1); });
    $('bA3Build').addEventListener('click', build);
    $('a3Fields').addEventListener('input', function (e) { var a = e.target && e.target.getAttribute && e.target.getAttribute('data-a3s'); if (a) typed(a, e.target.value); });
    $('a3Fields').addEventListener('change', check);
    $('a3Fields').addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target && e.target.blur) e.target.blur(); });
    $('a3Fields').addEventListener('focusin', function (e) { var t = e.target; if (t && t.scrollIntoView) setTimeout(function () { try { t.scrollIntoView({ block: 'center' }); } catch (x) { /* older browsers */ } }, 300); });
    $('swA3Keep').addEventListener('change', function () { ui.keep = $('swA3Keep').checked; if (ui.keep && ui.dims) ui.ratio = copy(ui.dims); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-a3]'), function (b) { b.addEventListener('click', function () { open(b.getAttribute('data-a3')); }); });
    window.addEventListener('resize', function () { if (ui.on && ui.step === 2) picture(); });
  }
  window.FEMAdd3 = { ui: ui, open: open, close: close, pick: pick, back: function () { step(1); }, typed: typed, build: build };
  try { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init(); }
  catch (e) { /* the rest of the app works without this screen */ }
})();
