/* Checks of Draw in 3D: the box, sphere and ellipsoid it builds, and the sketch pad on the page.
   Run: node test-draw3.js   (after node build.js) */
'use strict';
var path = require('path'), fs = require('fs');
var src = path.join(__dirname, '..', 'src');
var F = require(path.join(src, 'core3s.js')), X = require(path.join(src, 'models3s.js')), H = require('./harnessS.js');
var pass = 0, failn = 0, PI = Math.PI, KEY = 'femmobile3s.v1';
function ok(name, cond, extra) { if (cond) pass++; else { failn++; console.log('FAIL ' + name + (extra ? '  ' + extra : '')); } }
function close(name, got, want, tol) { ok(name, Math.abs(got - want) <= tol * Math.abs(want), 'got ' + got + ' want ' + want); }
function volume(ex) { var D = F.dims(ex.model), v = 0; for (var q = 0; q < D.ne; q++) v += F.elemK(ex.model, q).size; return v; }
/* the sharpest corner of any brick: 1 for a cube, 0 for a flat one, below 0 for one turned inside out */
function sharpest(model) {
  var P = model.X, c = model.conn, worst = 1, nb = [[1, 3, 4], [2, 0, 5], [3, 1, 6], [0, 2, 7], [7, 5, 0], [4, 6, 1], [5, 7, 2], [6, 4, 3]];
  for (var e = 0; e < c.length / 8; e++) for (var k = 0; k < 8; k++) {
    var p = c[8 * e + k], v = nb[k].map(function (j) { var q = c[8 * e + j]; return [P[3 * q] - P[3 * p], P[3 * q + 1] - P[3 * p + 1], P[3 * q + 2] - P[3 * p + 2]]; }), a = v[0], b = v[1], d = v[2];
    worst = Math.min(worst, (a[0] * (b[1] * d[2] - b[2] * d[1]) - a[1] * (b[0] * d[2] - b[2] * d[0]) + a[2] * (b[0] * d[1] - b[1] * d[0])) / (Math.hypot(a[0], a[1], a[2]) * Math.hypot(b[0], b[1], b[2]) * Math.hypot(d[0], d[1], d[2])));
  }
  return worst;
}

/* ---------- 1. which shapes are taken ---------- */
ok('the list has the entry for the user\'s own shape', X.LIST.some(function (x) { return x.id === 'own'; }));
ok('it starts as a box of 1 x 0.25 x 0.25 m', JSON.stringify(X.shape()) === JSON.stringify({ k: 'box', x: 1, y: 0.25, z: 0.25 }));
ok('a shape of an unknown kind is refused', !X.setShape({ k: 'cone', x: 1, y: 1, z: 1 }) && !X.setShape(null));
ok('sizes that are not numbers, zero or out of range are refused', !X.setShape({ k: 'box', x: NaN, y: 1, z: 1 }) && !X.setShape({ k: 'box', x: 0, y: 1, z: 1 }) && !X.setShape({ k: 'box', x: 0.005, y: 0.05, z: 0.05 }) && !X.setShape({ k: 'box', x: 200, y: 50, z: 50 }));
ok('a box more than 20 times longer than thin is refused, one of exactly 20 is taken', !X.setShape({ k: 'box', x: 2.1, y: 0.1, z: 1 }) && X.setShape({ k: 'box', x: 2, y: 0.1, z: 1 }));
ok('an ellipsoid more than 5 times longer than thin is refused, one of exactly 5 is taken', !X.setShape({ k: 'ellipsoid', x: 1, y: 0.19, z: 1 }) && X.setShape({ k: 'ellipsoid', x: 1, y: 0.2, z: 1 }));
ok('a refused shape leaves the last good one in place', X.shape().k === 'ellipsoid' && X.shape().y === 0.2);
ok('a sphere takes its one size from x', X.setShape({ k: 'sphere', x: 0.8, y: 5, z: 'no' }) && X.shape().y === 0.8 && X.shape().z === 0.8);
ok('the shape handed back is a copy', (function () { var s = X.shape(); s.x = 99; return X.shape().x === 0.8; })());

/* ---------- 2. the meshes ---------- */
var NAMES = { box: ['Left end', 'Right end', 'Top', 'Bottom', 'Front', 'Back'], ball: ['Top', 'Bottom', 'Left', 'Right', 'Front', 'Back'] };
[{ k: 'box', x: 2, y: 0.2, z: 0.4 }, { k: 'box', x: 0.3, y: 0.3, z: 1.5 }, { k: 'box', x: 1, y: 1, z: 1 }, { k: 'sphere', x: 1 }, { k: 'ellipsoid', x: 2, y: 1, z: 0.5 }, { k: 'ellipsoid', x: 0.5, y: 0.5, z: 2.5 }, { k: 'ellipsoid', x: 0.02, y: 0.05, z: 0.1 }].forEach(function (p) {
  ok('shape taken: ' + JSON.stringify(p), X.setShape(p));
  var sh = X.shape(), exact = p.k === 'box' ? sh.x * sh.y * sh.z : PI / 6 * sh.x * sh.y * sh.z;
  [0, 1, 2].forEach(function (lv) {
    var tag = p.k + ' ' + sh.x + ' x ' + sh.y + ' x ' + sh.z + ' L' + lv + ': ', ex = X.build('own', lv), v = volume(ex), seen = {}, twice = 0, inRegions = 0, area = 0;
    ok(tag + 'no brick is turned inside out or flat', sharpest(ex.model) > (p.k === 'box' ? 0.999 : 0.15), 'sharpest corner ' + sharpest(ex.model).toFixed(3));
    if (p.k === 'box') close(tag + 'volume', v, exact, 1e-9); else ok(tag + 'volume a little under the round shape, closer with a finer mesh', v < exact && v > [0.93, 0.965, 0.98][lv] * exact, (v / exact).toFixed(4));
    ok(tag + 'six named faces', ex.regions.length === 6 && ex.regions.map(function (r) { return r.name; }).join() === NAMES[p.k === 'box' ? 'box' : 'ball'].join());
    ex.regions.forEach(function (r) { inRegions += r.faces.length; area += r.size; r.faces.forEach(function (f) { var key = f[0] + '_' + f[1]; if (seen[key]) twice++; seen[key] = 1; }); });
    ok(tag + 'every outside face belongs to exactly one named face', inRegions === ex.skin.length && twice === 0, inRegions + ' of ' + ex.skin.length + ', ' + twice + ' twice');
    if (p.k === 'box') close(tag + 'surface area', area, 2 * (sh.x * sh.y + sh.y * sh.z + sh.x * sh.z), 1e-9);
    if (p.k === 'sphere') ok(tag + 'surface area a little under that of the sphere', area < PI * sh.x * sh.x && area > 0.95 * PI * sh.x * sh.x, String(area));
    if (p.k !== 'box') ok(tag + 'opposite faces are the same size', Math.abs(ex.byName.Top.size - ex.byName.Bottom.size) < 1e-9 * area && Math.abs(ex.byName.Left.size - ex.byName.Right.size) < 1e-9 * area && Math.abs(ex.byName.Front.size - ex.byName.Back.size) < 1e-9 * area);
    var cfg = X.defaults(ex), r = X.run(ex, cfg);
    ok(tag + 'solves with the set-up it starts with', r.ok && r.maxU > 0 && isFinite(r.maxVm), r.error || '');
    ok(tag + 'the load is the 10 kN asked for', r.ok && Math.abs(Math.hypot(r.load[0], r.load[1], r.load[2]) - 10e3) < 1e-6 * 10e3);
    ok(tag + 'the name under the title tells the sizes', new RegExp('^' + (p.k === 'box' ? 'Box' : p.k === 'sphere' ? 'Sphere' : 'Ellipsoid') + ' .* m.*from your sketch$').test(ex.sub), ex.sub);
    if (lv === 1) { cfg = X.defaults(ex); cfg.g = 1; cfg.loads = []; r = X.run(ex, cfg); close(tag + 'under its own weight the load is the weight of the mesh', -r.load[2], 7850 * 9.81 * v, 1e-9); }
  });
});

/* ---------- 3. against theory ---------- */
(function () {
  X.setShape({ k: 'box', x: 2, y: 0.2, z: 0.4 });
  var ex = X.build('own', 1), cfg = X.defaults(ex), r = X.run(ex, cfg), ref = X.build('beam', 1), rr;
  ok('a lying slender box is held at the left end and pushed down at the right', cfg.sup['Left end'] === 'fix' && cfg.loads[0].r === 'Right end' && cfg.loads[0].d[2] === -1);
  ok('  it shows two textbook answers', r.checks.length === 2, String(r.checks.length));
  r.checks.forEach(function (c) { close('  ' + c.label + ' within 2 % of beam theory', c.fe, c.ref, 0.02); });
  var rc = X.defaults(ref); rc.loads[0].v = 10e3; rr = X.run(ref, rc);
  close('  and moves like the Solid cantilever example of the same size', r.maxU, rr.maxU, 0.01);
  cfg = X.defaults(ex); cfg.sup.Top = 'fix'; ok('  no textbook answer once another face is held', X.run(ex, cfg).checks.length === 0);
  cfg = X.defaults(ex); cfg.loads[0].d = [0, 1, 0]; ok('  nor when the push is turned', X.run(ex, cfg).checks.length === 0);
  X.setShape({ k: 'box', x: 0.3, y: 0.3, z: 1.5 }); ex = X.build('own', 1); cfg = X.defaults(ex); r = X.run(ex, cfg);
  ok('a standing slender box is held at the bottom and pushed sideways at the top', cfg.sup.Bottom === 'fix' && cfg.loads[0].r === 'Top' && cfg.loads[0].d[0] === 1 && r.checks.length === 2);
  r.checks.forEach(function (c) { close('  ' + c.label + ' within 4 % of beam theory', c.fe, c.ref, 0.04); });
  X.setShape({ k: 'box', x: 0.3, y: 1.5, z: 0.3 }); ex = X.build('own', 1); cfg = X.defaults(ex); r = X.run(ex, cfg);
  ok('a box that is longest into the picture is held at the front and pushed down at the back', cfg.sup.Front === 'fix' && cfg.loads[0].r === 'Back' && cfg.loads[0].d[2] === -1 && r.checks.length === 2, JSON.stringify(cfg.sup));
  r.checks.forEach(function (c) { close('  ' + c.label + ' within 4 % of beam theory', c.fe, c.ref, 0.04); });
  X.setShape({ k: 'box', x: 2, y: 2, z: 0.2 }); ex = X.build('own', 0); r = X.run(ex, X.defaults(ex));
  ok('a flat slab has two layers of bricks even on the coarse mesh', (function () { var zs = {}, P = ex.model.X; for (var i = 2; i < P.length; i += 3) zs[P[i].toFixed(6)] = 1; return Object.keys(zs).length >= 3; })());
  ok('  and, being a plate and not a bar, shows no beam answer', r.checks.length === 0 && r.maxU > 0);
  var fine = X.build('own', 1), rf = X.run(fine, X.defaults(fine)); close('  its coarse mesh moves within 15 % of the normal one', r.maxU, rf.maxU, 0.15);
  X.setShape({ k: 'box', x: 1, y: 1, z: 1 }); ex = X.build('own', 1); ok('a cube solves but is no beam, so it shows no textbook answer', X.run(ex, X.defaults(ex)).checks.length === 0);
  cfg = X.defaults(ex); cfg.sup = { Bottom: 'sym', 'Left end': 'sym', Front: 'sym' }; cfg.loads = [{ r: 'Top', k: 'p', v: 1e6 }]; r = X.run(ex, cfg);
  var top = X.nearestNode(ex, [0.5, 0.5, 0.5]);
  close('a cube squeezed between sliding faces shortens by p h / E', -r.U[top * 3 + 2], 1e6 * 1 / 210e9, 1e-6);
  close('  and widens by Poisson\'s ratio', r.U[top * 3], 0.3 * 1e6 * 1 / 210e9, 1e-6);
  /* a ball pressed evenly all round shrinks evenly: u = -p (1 - 2 nu) r / E, with no shape change and so no von Mises stress */
  [['sphere', { k: 'sphere', x: 2 }], ['ellipsoid', { k: 'ellipsoid', x: 2, y: 1, z: 0.5 }]].forEach(function (it) {
    X.setShape(it[1]); var sh = X.shape();
    [0, 1, 2].forEach(function (lv) {
      var e = X.build('own', lv), c = X.defaults(e), p = 1e6, hx = sh.x / 2, hy = sh.y / 2;
      c.sup = {}; c.loads = e.regions.map(function (q) { return { r: q.name, k: 'p', v: p }; });
      c.psup = [{ t: 'n', at: [0, 0, 0], k: 'pin' }, { t: 'n', at: [hx, 0, 0], k: 'y' }, { t: 'n', at: [hx, 0, 0], k: 'z' }, { t: 'n', at: [0, hy, 0], k: 'z' }];
      var s = X.run(e, c), n = X.nearestNode(e, [hx, 0, 0]);
      ok(it[0] + ' L' + lv + ' under pressure all round: solves', s.ok, s.error || '');
      close('  shrinks by p (1 - 2 nu) r / E', -s.U[n * 3], p * 0.4 * hx / 210e9, 1e-6);
      ok('  with no von Mises stress to speak of', s.maxVm < 1e-3 * p, String(s.maxVm));
    });
  });
  X.setShape({ k: 'sphere', x: 1 }); var b = X.build('own', 1), bc = X.defaults(b), br = X.run(b, bc), tp = X.nearestNode(b, [0, 0, 0.5]);
  ok('a ball held below and pushed down on top: the top goes down and stays on the axis', br.U[tp * 3 + 2] < 0 && Math.abs(br.U[tp * 3]) < 1e-6 * br.maxU && Math.abs(br.U[tp * 3 + 1]) < 1e-6 * br.maxU);
  bc = X.defaults(b); bc.sup = {}; ok('  with nothing held it says so', X.run(b, bc).error === 'nosupport');
  ok('  a curved face offers Fixed only, and takes a force or a pressure', b.byName.Top.sup.length === 1 && b.byName.Top.sup[0].k === 'fix' && b.byName.Top.loads.join() === 'f,p');
  X.setShape({ k: 'box', x: 1, y: 0.25, z: 0.25 });
})();

/* ---------- 4. the pad on the page ---------- */
function page(opts) {
  var t = H.open(Object.assign({ canvas: 'cvD3' }, opts || {})), base = t.win.Element.prototype.getBoundingClientRect, sz = t.size();
  t.win.Element.prototype.getBoundingClientRect = function () {
    if (this.id === 'd3Pad' || this.id === 'cvD3') return { left: 0, top: 52, right: sz[0], bottom: 52 + 360, width: sz[0], height: 360, x: 0, y: 52 };
    if (this.id === 'cvD3P') return { left: 0, top: 0, right: 340, bottom: 170, width: 340, height: 170, x: 0, y: 0 };
    return base.call(this);
  };
  t.d3 = function () { return t.win.FEMDraw3; };
  t.sketch = function (fn, n) { var p = fn(0); t.rawEv('pointerdown', 1, p[0], p[1]); for (var i = 1; i <= n; i++) { p = fn(i / n); t.rawEv('pointermove', 1, p[0], p[1]); } t.rawEv('pointerup', 1, p[0], p[1]); };
  return t;
}
function ring(cx, cy, a, b, turn) { return function (s) { return [cx + a * Math.cos(turn * s), cy + b * Math.sin(turn * s)]; }; }
function poly(v) { var pts = v.concat([v[0]]); return function (s) { var m = pts.length - 1, x = Math.min(m - 1e-9, s * m), i = Math.floor(x), f = x - i; return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f]; }; }
function sel(t, q) { return Array.from(t.doc.querySelectorAll(q)); }
function on(t) { return sel(t, '[data-d3k].on').map(function (b) { return b.getAttribute('data-d3k'); }).join(); }
function until(fn, ms) { var t0 = Date.now(); return new Promise(function (res) { (function go() { if (fn()) res(true); else if (Date.now() - t0 > (ms || 15000)) res(false); else setTimeout(go, 15); })(); }); }

(async function () {
  var t = page(), d;
  await t.wait(20);
  ok('page loads without errors', t.errors.length === 0, t.errors.join(' | '));
  ok('the pad is there and hidden', !!t.d3() && t.hidden('draw3') && !t.d3().ui.on);
  ok('the 2D menu still lists the eight examples, and has Draw a shape', sel(t, '#menu [data-exo]').length === 8 && sel(t, '#menu [data-d3="new"]').length === 1);
  ok('the floater\'s sheet has it too', sel(t, '#model3 [data-d3="new"]').length === 1);
  ok('My shape is not offered before one is made', t.hidden('bSOwn') && t.hidden('bSOwnEdit') && t.api().shape() === null);
  t.click('#bMenu'); ok('the menu is open', !t.hidden('menu'));
  t.click('#menu [data-d3="new"]');
  ok('Draw a shape opens the pad and closes the menu', !t.hidden('draw3') && t.d3().ui.on && t.hidden('menu') && t.hidden('backdrop'));
  ok('it starts on the drawing step with nothing picked', !t.hidden('d3Step1') && t.hidden('d3Step2') && on(t) === '' && t.doc.getElementById('bD3Next').disabled && !t.hidden('d3Empty'));
  ok('Undo and Clear are off while the pad is empty', t.doc.getElementById('bD3Undo').disabled && t.doc.getElementById('bD3Clear').disabled);
  t.tapScreen(100, 100); ok('a tap draws nothing', t.d3().ui.strokes.length === 0);
  t.rawEv('pointerdown', 1, 50, 50); t.rawEv('pointermove', 1, 150, 60); t.rawEv('pointercancel', 1, 150, 60); ok('a stroke the phone takes away is dropped', t.d3().ui.strokes.length === 0 && t.d3().ui.pid === null);
  t.sketch(ring(190, 180, 110, 110, 6.4), 60);
  ok('a circle drawn with the finger is kept as one cleaned stroke', t.d3().ui.strokes.length === 1 && t.d3().ui.strokes[0][0].k === 'circle' && t.hidden('d3Empty'));
  ok('it reads as a sphere, and says so', on(t) === 'sphere' && /looks like a sphere/.test(t.text('d3Said')) && !t.doc.getElementById('bD3Next').disabled, t.text('d3Said'));
  ok('the picture on the pad has ink', (function () { var s = t.surface('cvD3'), px = s.getContext('2d').getImageData(0, 0, s.width, s.height).data, n = 0; for (var i = 3; i < px.length; i += 4) if (px[i]) n++; return n > 500; })());
  t.rawEv('pointerdown', 1, 80, 180); t.rawEv('pointerdown', 2, 300, 300); t.rawEv('pointermove', 2, 310, 310); t.rawEv('pointerup', 2, 310, 310); t.rawEv('pointerup', 1, 80, 180);
  ok('a second finger does not start a second stroke', t.d3().ui.strokes.length === 1);
  t.click('#bD3Next');
  ok('Next shows the sizes step with one field for a sphere', t.hidden('d3Step1') && !t.hidden('d3Step2') && sel(t, '[data-d3s]').length === 1 && /sphere/.test(t.text('d3Title')));
  ok('the diameter starts at 1 m', sel(t, '[data-d3s]')[0].value === '1' && !t.doc.getElementById('bD3Build').disabled);
  t.setInput('[data-d3s="x"]', '0'); ok('a size of zero cannot be built and says why', t.doc.getElementById('bD3Build').disabled && /between 10 mm and 100 m/.test(t.text('d3Err')));
  t.setInput('[data-d3s="x"]', ''); ok('a half-typed size turns Build it off without a message yet', t.doc.getElementById('bD3Build').disabled && t.text('d3Err') === '');
  t.setInput('[data-d3s="x"]', '', 'change'); ok('once the field is left, it asks for a number with a point', /with a point for decimals/.test(t.text('d3Err')));
  t.setInput('[data-d3s="x"]', '2.5'); ok('a good size clears the message', t.d3().ui.dims.x === 2.5 && !t.doc.getElementById('bD3Build').disabled && t.text('d3Err') === '');
  t.setInput('[data-d3s="x"]', '2');
  ok('the little picture names the size', t.texts.some(function (s) { return s === 'Diameter 2 m'; }));
  t.click('#bD3Build');
  ok('Build it closes the pad and opens the solids screen on the shape', t.hidden('draw3') && t.ui().on && t.S().id === 'own' && t.doc.getElementById('app').classList.contains('m3s'));
  ok('it is a sphere of 2 m', JSON.stringify(t.api().shape()) === JSON.stringify({ k: 'sphere', x: 2, y: 2, z: 2 }) && /^Sphere 2 m across/.test(t.ex().sub), t.ex().sub);
  ok('it starts held below and pushed on top', t.cfg().sup.Bottom === 'fix' && t.cfg().loads[0].r === 'Top' && t.cfg().loads[0].v === 10e3);
  ok('Solve gives a result', t.api().solve() === true && !!t.ui().result && t.ui().result.maxU > 0);
  ok('a named face can be tapped', (function () { t.api().setMode('view'); var p = t.regionXY('Top'); return !!p; })());
  t.click('#bSExamples');
  ok('the sheet now offers My shape and Change its sizes, and tells the shape', !t.hidden('bSOwn') && !t.hidden('bSOwnEdit') && t.doc.getElementById('bSOwn').classList.contains('cur') && /^Sphere 2 m across, from your sketch\. /.test(t.text('exSSub')));
  ok('the list of examples above it is still the eight', sel(t, '#exSList [data-exs]').length === 8);
  t.click('#bSOwnEdit');
  ok('Change its sizes opens the sizes step with the shape as it is', !t.hidden('draw3') && !t.hidden('d3Step2') && sel(t, '[data-d3s]')[0].value === '2' && t.hidden('modelS') && t.text('bD3Back') === 'Draw again');
  t.setInput('[data-d3s="x"]', '0.5'); t.click('#bD3Build');
  ok('a new size rebuilds the shape on its starting set-up', t.api().shape().x === 0.5 && /^Sphere 0.5 m across/.test(t.ex().sub) && t.cfg().sup.Bottom === 'fix' && !t.ui().result);
  t.cfg().sup.Left = 'fix'; t.cfg().loads[0].v = 5e3;
  t.d3().open('edit'); t.click('#bD3Build');
  ok('building the same sizes again keeps what was set on it', t.cfg().sup.Left === 'fix' && t.cfg().loads[0].v === 5e3);
  t.d3().open('edit'); t.setInput('[data-d3s="x"]', '0.6'); t.click('#bD3Build');
  ok('another size puts supports and loads back to the start, and says so', !t.cfg().sup.Left && t.cfg().loads[0].v === 10e3 && /back to the starting set-up/.test(t.text('toastS')) && !t.hidden('toastS'), t.text('toastS'));
  t.d3().open('edit'); t.setInput('[data-d3s="x"]', '0.5'); t.click('#bD3Build');
  var lo = Infinity, hi = -Infinity, P = t.ex().model.X; for (var i = 0; i < P.length; i += 3) { lo = Math.min(lo, P[i]); hi = Math.max(hi, P[i]); }
  close('the mesh is 0.5 m across', hi - lo, 0.5, 1e-9);
  await t.wait(450);
  var saved = JSON.parse(t.win.localStorage.getItem(KEY));
  ok('the shape is saved with the rest', saved.id === 'own' && saved.shape && saved.shape.k === 'sphere' && saved.shape.x === 0.5, JSON.stringify(saved.shape));

  /* a box, drawn from the solids screen */
  t.click('#bSExamples'); t.click('#modelS [data-d3="new"]');
  ok('Draw a shape in the solids sheet opens an empty pad', !t.hidden('draw3') && !t.hidden('d3Step1') && t.d3().ui.strokes.length === 0 && t.text('bD3Next') === 'Next: sizes');
  t.sketch(poly([[60, 120], [260, 120], [260, 260], [60, 260]]), 80);
  ok('a rectangle reads as a box', on(t) === 'box' && /box/.test(t.text('d3Said')), t.text('d3Said'));
  t.sketch(function (s) { return [60 + 60 * s, 120 - 60 * s]; }, 12); t.sketch(function (s) { return [260 + 60 * s, 120 - 60 * s]; }, 12); t.sketch(function (s) { return [260 + 60 * s, 260 - 60 * s]; }, 12);
  t.sketch(function (s) { return [120 + 200 * s, 60]; }, 20); t.sketch(function (s) { return [320, 60 + 140 * s]; }, 16);
  ok('with its depth lines it is a box drawn in 3D', t.d3().ui.strokes.length === 6 && t.d3().ui.guess.k === 'box' && t.d3().ui.guess.view === '3d');
  t.click('#bD3Undo'); ok('Undo takes the last stroke off', t.d3().ui.strokes.length === 5);
  t.sketch(function (s) { return [320, 60 + 140 * s]; }, 16);
  t.click('#bD3Next'); d = t.d3().ui.dims;
  ok('the sizes follow the sketch: 1 m wide, 0.7 m high, 0.42 m deep', sel(t, '[data-d3s]').length === 3 && d.x === 1 && Math.abs(d.z - 0.7) < 0.03 && Math.abs(d.y - 0.42) < 0.03, JSON.stringify(d));
  t.setInput('[data-d3s="x"]', '2');
  ok('with Keep the proportions on, one new size scales the others', t.d3().ui.dims.x === 2 && Math.abs(t.d3().ui.dims.z - 1.4) < 0.06 && sel(t, '[data-d3s="z"]')[0].value === String(t.d3().ui.dims.z));
  t.doc.getElementById('swD3Keep').checked = false; t.doc.getElementById('swD3Keep').dispatchEvent(new t.win.Event('change', { bubbles: true }));
  t.setInput('[data-d3s="y"]', '0.2'); t.setInput('[data-d3s="z"]', '0.4');
  ok('with it off, each size is its own', JSON.stringify(t.d3().ui.dims) === JSON.stringify({ k: 'box', x: 2, y: 0.2, z: 0.4 }), JSON.stringify(t.d3().ui.dims));
  t.setInput('[data-d3s="y"]', '0.05'); ok('a box too thin to mesh well cannot be built', t.doc.getElementById('bD3Build').disabled && /20 times/.test(t.text('d3Err')));
  t.setInput('[data-d3s="y"]', '0.2');
  t.click('#bD3Back'); ok('Back returns to the drawing, which is still there', !t.hidden('d3Step1') && t.d3().ui.strokes.length === 6);
  t.click('#bD3Next'); t.doc.getElementById('swD3Keep').checked = false; t.doc.getElementById('swD3Keep').dispatchEvent(new t.win.Event('change', { bubbles: true }));
  t.setInput('[data-d3s="x"]', '2'); t.setInput('[data-d3s="y"]', '0.2'); t.setInput('[data-d3s="z"]', '0.4'); t.click('#bD3Build');
  ok('the box is built, with the set-up of a box and not that of the sphere before it', t.api().shape().k === 'box' && t.cfg().sup['Left end'] === 'fix' && !t.cfg().sup.Bottom && t.cfg().loads[0].r === 'Right end', JSON.stringify(t.cfg().sup));
  t.api().solve();
  ok('solved, it shows the two beam answers within 4 %', t.ui().result.checks.length === 2 && t.ui().result.checks.every(function (c) { return Math.abs(c.fe / c.ref - 1) < 0.04; }));
  ok('no errors so far', t.errors.length === 0, t.errors.join(' | '));

  /* picking a shape by hand, and an ellipsoid */
  t.api().close(); ok('back on the 2D sketch', !t.ui().on);
  t.d3().open('new'); t.click('[data-d3k="ellipsoid"]');
  ok('a shape can be picked without drawing', on(t) === 'ellipsoid' && !t.doc.getElementById('bD3Next').disabled && /You picked an ellipsoid/.test(t.text('d3Said')));
  t.click('#bD3Next'); ok('it then starts at 1 x 0.5 x 0.5 m', JSON.stringify(t.d3().ui.dims) === JSON.stringify({ x: 1, y: 0.5, z: 0.5 }));
  t.click('#bD3Back'); t.click('#bD3Clear');
  t.sketch(ring(190, 180, 150, 60, 6.35), 70);
  ok('an oval reads as an ellipsoid', on(t) === 'ellipsoid' && t.d3().ui.strokes[0][0].k === 'oval' && /looks like an ellipsoid/.test(t.text('d3Said')));
  t.click('[data-d3k="box"]'); ok('a tap on another shape overrules the guess', on(t) === 'box' && /you picked a box/.test(t.text('d3Said')), t.text('d3Said'));
  t.sketch(ring(190, 180, 40, 40, 6.35), 40); ok('the pick stays when another stroke is added', on(t) === 'box' && t.d3().ui.strokes.length === 2);
  t.click('#bD3Undo'); ok('Undo takes that stroke off again', t.d3().ui.strokes.length === 1 && t.d3().ui.raw.length === 1);
  t.click('[data-d3k="ellipsoid"]'); ok('picking what the sketch looks like says so', /also how I read the sketch/.test(t.text('d3Said')));
  t.click('#bD3Next'); t.setInput('[data-d3s="x"]', '3'); t.click('#bD3Back'); t.click('#bD3Next');
  ok('typed sizes survive a look back at the drawing', t.d3().ui.dims.x === 3 && sel(t, '[data-d3s]')[0].value === '3');
  (function () { var z0 = t.d3().ui.dims.z / t.d3().ui.dims.x; for (var i = 0; i < 30; i++) t.setInput('[data-d3s="x"]', String(1 + (i % 7) * 0.37)); t.setInput('[data-d3s="x"]', '3');
    ok('thirty edits with the proportions kept do not drift', Math.abs(t.d3().ui.dims.z / 3 - z0) < 1e-3, String(t.d3().ui.dims.z)); })();
  t.setInput('[data-d3s="x"]', '1'); t.click('#bD3Back');
  t.click('[data-d3k="ellipsoid"]'); t.click('#bD3Next'); d = t.d3().ui.dims;
  ok('the ellipsoid is 1 m long, 0.4 m high and as deep as it is high', d.x === 1 && Math.abs(d.z - 0.4) < 0.03 && d.y === d.z, JSON.stringify(d));
  t.click('#bD3Build');
  ok('from the 2D sketch, Build it opens the solids screen on the ellipsoid', t.ui().on && t.S().id === 'own' && /^Ellipsoid 1 x /.test(t.ex().sub) && t.cfg().sup.Bottom === 'fix');
  ok('it solves', t.api().solve() === true && t.ui().result.maxU > 0);
  t.d3().open('edit'); t.click('#bD3Close'); ok('Close leaves the shape as it was', t.hidden('draw3') && t.api().shape().k === 'ellipsoid');
  t.d3().open('edit'); t.setInput('[data-d3s="x"]', '2'); t.click('#bD3Back'); t.click('#bD3Next');
  ok('Draw again and straight on keeps the sizes of the shape', t.d3().ui.dims.x === 2 && t.d3().ui.kind === 'ellipsoid', JSON.stringify(t.d3().ui.dims));
  t.click('#bD3Back'); t.rawEv('pointerdown', 1, 80, 180); t.rawEv('pointermove', 1, 180, 185);
  t.rawEv('pointerdown', 5, 60, 60, { primary: true }); t.rawEv('pointermove', 5, 200, 70, { primary: true }); t.rawEv('pointerup', 5, 200, 70, { primary: true });
  ok('a stroke that never ended does not block the next finger', t.d3().ui.strokes.length === 1 && t.d3().ui.pid === null);
  t.click('#bD3Close');
  t.api().pick('plate'); ok('another example can be picked, and My shape stays on offer', t.S().id === 'plate' && (t.click('#bSExamples'), !t.hidden('bSOwn') && !t.doc.getElementById('bSOwn').classList.contains('cur')));
  t.click('#bSOwn'); ok('My shape brings the ellipsoid back', t.S().id === 'own' && t.hidden('modelS') && /^Ellipsoid/.test(t.ex().sub));
  t.api().level(2); ok('a finer mesh keeps the shape', t.ex().model.conn.length / 8 === 2048 && /^Ellipsoid/.test(t.ex().sub));
  var okModes = t.api().modes ? true : false; ok('the Modes tool is there for it', okModes);
  ok('no errors at the end', t.errors.length === 0, t.errors.join(' | '));
  await t.wait(450);
  var store = {}; store[KEY] = t.win.localStorage.getItem(KEY); t.close();

  /* opened again later */
  t = page({ storage: store }); await t.wait(30);
  ok('opened again, the page shows the saved shape', t.errors.length === 0 && t.ui().on && t.S().id === 'own' && t.api().shape().k === 'ellipsoid' && /^Ellipsoid 1 x /.test(t.ex().sub), t.errors.join(' | '));
  t.close();
  store[KEY] = JSON.stringify(Object.assign(JSON.parse(store[KEY]), { shape: { k: 'box', x: 1, y: 1e-9, z: 1 } }));
  t = page({ storage: store }); await t.wait(30);
  ok('a saved shape that cannot be built falls back to the starting box', t.errors.length === 0 && t.S().id === 'own' && t.api().shape() === null && /^Box 1 x 0.25 x 0.25 m/.test(t.ex().sub), t.errors.join(' | '));
  t.close();
  t = page({ hash: '#own', dark: true }); await t.wait(30);
  ok('a link ending in #own opens the starting box, also in the dark theme', t.errors.length === 0 && t.ui().on && t.S().id === 'own');
  t.d3().open('new'); t.sketch(ring(190, 180, 110, 110, 6.4), 60); ok('the pad draws in the dark theme', t.d3().ui.guess.k === 'sphere' && t.errors.length === 0);
  t.close();

  console.log(pass + ' passed, ' + failn + ' failed');
  process.exit(failn ? 1 : 0);
})().catch(function (e) { console.log('FAIL the test stopped: ' + (e && e.stack || e)); process.exit(1); });
