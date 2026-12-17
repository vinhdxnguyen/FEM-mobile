/* Checks of Add 3D: the box, cylinder, sphere and ellipsoid it builds, and the screen to pick one on the page.
   Run: node test-add3.js   (after node build.js) */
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
ok('a cylinder more than 10 times higher than wide, or wider than high, is refused, one of exactly 10 is taken', !X.setShape({ k: 'cylinder', x: 1, z: 10.1 }) && !X.setShape({ k: 'cylinder', x: 1, z: 0.09 }) && X.setShape({ k: 'cylinder', x: 1, z: 10 }) && X.setShape({ k: 'cylinder', x: 1, z: 0.1 }));
ok('a cylinder is round: its depth follows its diameter', X.setShape({ k: 'cylinder', x: 0.4, y: 7, z: 1 }) && X.shape().y === 0.4 && X.shape().z === 1);
ok('a kind named like something every object has is refused', !X.setShape({ k: 'constructor', x: 1, y: 1, z: 1 }) && !X.setShape({ k: 'toString', x: 1, y: 1, z: 1 }));
X.setShape({ k: 'ellipsoid', x: 1, y: 0.2, z: 1 });
ok('a sphere takes its one size from x', X.setShape({ k: 'sphere', x: 0.8, y: 5, z: 'no' }) && X.shape().y === 0.8 && X.shape().z === 0.8);
ok('the shape handed back is a copy', (function () { var s = X.shape(); s.x = 99; return X.shape().x === 0.8; })());

/* ---------- 2. the meshes ---------- */
var NAMES = { box: ['Left end', 'Right end', 'Top', 'Bottom', 'Front', 'Back'], ball: ['Top', 'Bottom', 'Left', 'Right', 'Front', 'Back'], cylinder: ['Top', 'Bottom', 'Side'] };
[{ k: 'cylinder', x: 1, z: 0.1 }, { k: 'cylinder', x: 0.5, z: 1 }, { k: 'cylinder', x: 0.3, z: 1.5 }, { k: 'cylinder', x: 0.02, z: 0.2 }, { k: 'box', x: 2, y: 0.2, z: 0.4 }, { k: 'box', x: 0.3, y: 0.3, z: 1.5 }, { k: 'box', x: 1, y: 1, z: 1 }, { k: 'sphere', x: 1 }, { k: 'ellipsoid', x: 2, y: 1, z: 0.5 }, { k: 'ellipsoid', x: 0.5, y: 0.5, z: 2.5 }, { k: 'ellipsoid', x: 0.02, y: 0.05, z: 0.1 }].forEach(function (p) {
  ok('shape taken: ' + JSON.stringify(p), X.setShape(p));
  var sh = X.shape(), exact = p.k === 'box' ? sh.x * sh.y * sh.z : p.k === 'cylinder' ? PI / 4 * sh.x * sh.x * sh.z : PI / 6 * sh.x * sh.y * sh.z;
  [0, 1, 2].forEach(function (lv) {
    var tag = p.k + ' ' + sh.x + ' x ' + sh.y + ' x ' + sh.z + ' L' + lv + ': ', ex = X.build('own', lv), v = volume(ex), seen = {}, twice = 0, inRegions = 0, area = 0;
    ok(tag + 'no brick is turned inside out or flat', sharpest(ex.model) > (p.k === 'box' ? 0.999 : 0.15), 'sharpest corner ' + sharpest(ex.model).toFixed(3));
    if (p.k === 'box') close(tag + 'volume', v, exact, 1e-9); else ok(tag + 'volume a little under the round shape, closer with a finer mesh', v < exact && v > (p.k === 'cylinder' ? 0.97 : [0.93, 0.965, 0.98][lv]) * exact, (v / exact).toFixed(4));
    ok(tag + 'the faces have their names', ex.regions.map(function (r) { return r.name; }).join() === NAMES[p.k === 'box' || p.k === 'cylinder' ? p.k : 'ball'].join());
    ok(tag + 'no more than about 2000 bricks', ex.model.conn.length / 8 <= 2200, String(ex.model.conn.length / 8));
    ex.regions.forEach(function (r) { inRegions += r.faces.length; area += r.size; r.faces.forEach(function (f) { var key = f[0] + '_' + f[1]; if (seen[key]) twice++; seen[key] = 1; }); });
    ok(tag + 'every outside face belongs to exactly one named face', inRegions === ex.skin.length && twice === 0, inRegions + ' of ' + ex.skin.length + ', ' + twice + ' twice');
    if (p.k === 'box') close(tag + 'surface area', area, 2 * (sh.x * sh.y + sh.y * sh.z + sh.x * sh.z), 1e-9);
    if (p.k === 'sphere') ok(tag + 'surface area a little under that of the sphere', area < PI * sh.x * sh.x && area > 0.95 * PI * sh.x * sh.x, String(area));
    if (p.k === 'cylinder') {
      ok(tag + 'top and bottom are the same size, a little under the circle', Math.abs(ex.byName.Top.size - ex.byName.Bottom.size) < 1e-9 * area && ex.byName.Top.size < PI / 4 * sh.x * sh.x && ex.byName.Top.size > 0.97 * PI / 4 * sh.x * sh.x);
      ok(tag + 'the wall is a little under the round one', ex.byName.Side.size < PI * sh.x * sh.z && ex.byName.Side.size > 0.99 * PI * sh.x * sh.z, String(ex.byName.Side.size / (PI * sh.x * sh.z)));
      ok(tag + 'the bricks are no more than about five times longer than wide on the normal and fine mesh', lv === 0 || sh.z / (ex.blocks[0].dim[2]) <= 5.2 * sh.x / (2 * ex.blocks[0].dim[0]), ex.blocks[0].dim.join());
    } else if (p.k !== 'box') ok(tag + 'opposite faces are the same size', Math.abs(ex.byName.Top.size - ex.byName.Bottom.size) < 1e-9 * area && Math.abs(ex.byName.Left.size - ex.byName.Right.size) < 1e-9 * area && Math.abs(ex.byName.Front.size - ex.byName.Back.size) < 1e-9 * area);
    var cfg = X.defaults(ex), r = X.run(ex, cfg);
    ok(tag + 'solves with the set-up it starts with', r.ok && r.maxU > 0 && isFinite(r.maxVm), r.error || '');
    ok(tag + 'the load is the 10 kN asked for', r.ok && Math.abs(Math.hypot(r.load[0], r.load[1], r.load[2]) - 10e3) < 1e-6 * 10e3);
    ok(tag + 'the name under the title tells the sizes', new RegExp('^' + p.k.charAt(0).toUpperCase() + p.k.slice(1) + ' .* m( across| high)?$').test(ex.sub) && !/sketch/.test(ex.sub), ex.sub);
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
  /* a cylinder */
  X.setShape({ k: 'cylinder', x: 0.3, z: 1.5 });
  [0, 1, 2].forEach(function (lv) {
    var e = X.build('own', lv), c = X.defaults(e), s = X.run(e, c);
    ok('a standing post L' + lv + ' is held at the bottom and pushed sideways at the top', c.sup.Bottom === 'fix' && c.loads[0].r === 'Top' && c.loads[0].d[0] === 1 && s.checks.length === 2, String(s.checks.length));
    s.checks.forEach(function (k) { close('  ' + k.label + ' within 5 % of beam theory for a round bar', k.fe, k.ref, 0.05); });
    ok('  the wall gives way a little more than the true round bar would, never much less', s.checks[0].fe > 0.98 * s.checks[0].ref);
  });
  var ce = X.build('own', 1), cc = X.defaults(ce);
  cc.sup.Side = 'fix'; ok('  no textbook answer once the wall is held too', X.run(ce, cc).checks.length === 0);
  cc = X.defaults(ce); cc.loads[0].d = [0, 1, 0]; ok('  nor when the push is turned', X.run(ce, cc).checks.length === 0);
  ok('  the ends offer Fixed and sliding, the wall Fixed only', ce.byName.Top.sup.length === 2 && ce.byName.Bottom.sup.length === 2 && ce.byName.Side.sup.length === 1 && ce.byName.Side.loads.join() === 'p,f');
  X.setShape({ k: 'cylinder', x: 1, z: 1 }); ce = X.build('own', 1);
  ok('a short cylinder solves but is no post, so it shows no textbook answer', (function () { var s = X.run(ce, X.defaults(ce)); return s.ok && s.checks.length === 0; })());
  cc = X.defaults(ce); cc.sup = { Bottom: 'sym' }; cc.loads = [{ r: 'Top', k: 'p', v: 1e6 }]; cc.psup = [{ t: 'n', at: [0, 0, -0.5], k: 'pin' }, { t: 'n', at: [0.5, 0, -0.5], k: 'y' }];
  var cr = X.run(ce, cc), ct = X.nearestNode(ce, [0, 0, 0.5]), cw = X.nearestNode(ce, [0.5, 0, 0]);
  ok('a cylinder pressed on top, standing on a sliding bottom: solves', cr.ok, cr.error || '');
  close('  it shortens by p h / E', -cr.U[ct * 3 + 2], 1e6 * 1 / 210e9, 1e-6);
  close('  and its wall moves out by Poisson\'s ratio', cr.U[cw * 3], 0.3 * 1e6 * 0.5 / 210e9, 1e-6);
  cc = X.defaults(ce); cc.loads = [{ r: 'Side', k: 'p', v: 1e6 }]; cr = X.run(ce, cc);
  ok('  pressure all round the wall pushes it sideways nowhere', cr.ok && Math.hypot(cr.load[0], cr.load[1], cr.load[2]) < 1e-6 * 1e6 * PI, String(cr.load));
  X.setShape({ k: 'box', x: 1, y: 0.25, z: 0.25 });
})();

/* ---------- 4. the screen on the page ---------- */
function page(opts) {
  var t = H.open(Object.assign({}, opts || {})), base = t.win.Element.prototype.getBoundingClientRect;
  t.win.Element.prototype.getBoundingClientRect = function () {
    if (this.id === 'cvA3') return { left: 0, top: 0, right: 340, bottom: 170, width: 340, height: 170, x: 0, y: 0 };
    return base.call(this);
  };
  t.a3 = function () { return t.win.FEMAdd3; };
  return t;
}
function sel(t, q) { return Array.from(t.doc.querySelectorAll(q)); }
function fieldsOf(t) { return sel(t, '[data-a3s]').map(function (i) { return i.getAttribute('data-a3s') + '=' + i.value; }).join(); }

(async function () {
  var t = page(), d;
  await t.wait(20);
  var shown = function (id) { return t.win.getComputedStyle(t.doc.getElementById(id)).display !== 'none'; };
  ok('page loads without errors', t.errors.length === 0, t.errors.join(' | '));
  ok('the screen is there and hidden, and the sketch pad is gone', !!t.a3() && t.hidden('add3') && !t.a3().ui.on && !t.doc.getElementById('draw3') && !t.win.FEMDraw3 && !t.win.FEMShape);
  ok('My shape is not offered before one is made', t.hidden('bSOwn') && t.hidden('bSOwnEdit') && t.api().shape() === null);

  /* the button in the top bar, next to 3D and 2D sketch, on all three screens */
  var bar = sel(t, '#top > *').map(function (b) { return b.id; }).join();
  ok('Add 3D sits in the top bar between 3D and 2D sketch', /b3Open,bA3,b3Back/.test(bar) && t.text('bA3') === 'Add 3D', bar);
  ok('it shows on the 2D screen beside 3D', shown('bA3') && shown('b3Open') && !shown('b3Back'));
  t.click('#bA3');
  ok('a tap on it opens the four shapes to pick from', !t.hidden('add3') && t.a3().ui.on && !t.hidden('a3Step1') && t.hidden('a3Step2') && sel(t, '[data-a3k]').map(function (b) { return b.textContent; }).join() === 'Box,Cylinder,Sphere,Ellipsoid' && t.text('a3Title') === 'Add a 3D shape');
  ok('none is marked before one is picked', sel(t, '[data-a3k].on').length === 0);
  t.click('#bA3Close'); ok('Close leaves the 2D screen as it was', t.hidden('add3') && !t.a3().ui.on && !/m3d|m3s/.test(t.doc.getElementById('app').className));
  t.click('#b3Open'); await t.wait(30);
  ok('it shows on the floater screen beside 2D sketch', /m3d/.test(t.doc.getElementById('app').className) && shown('bA3') && shown('b3Back') && !shown('b3Open'));
  t.click('#bA3'); ok('and opens from there', !t.hidden('add3') && !t.hidden('a3Step1'));
  t.click('#bA3Close'); t.click('#b3Back'); await t.wait(20);

  /* the menus have it too */
  ok('the 2D menu still lists the eight examples, and has Add a shape', sel(t, '#menu [data-exo]').length === 8 && sel(t, '#menu [data-a3="new"]').length === 1);
  ok('the floater\'s sheet has it too', sel(t, '#model3 [data-a3="new"]').length === 1);
  t.click('#bMenu'); ok('the menu is open', !t.hidden('menu'));
  t.click('#menu [data-a3="new"]');
  ok('Add a shape opens the screen and closes the menu', !t.hidden('add3') && t.a3().ui.on && t.hidden('menu') && t.hidden('backdrop'));

  /* a sphere */
  t.click('[data-a3k="sphere"]');
  ok('a tap on Sphere goes straight to its one size', t.hidden('a3Step1') && !t.hidden('a3Step2') && fieldsOf(t) === 'x=1' && t.text('a3Title') === 'Sizes of the sphere' && t.doc.getElementById('swA3Keep').parentNode.hidden);
  ok('Build it is ready with the starting size', !t.doc.getElementById('bA3Build').disabled && t.text('a3Err') === '');
  t.setInput('[data-a3s="x"]', '0'); ok('a size of zero cannot be built and says why', t.doc.getElementById('bA3Build').disabled && /between 10 mm and 100 m/.test(t.text('a3Err')) && /10 times for a cylinder/.test(t.text('a3Err')));
  t.setInput('[data-a3s="x"]', ''); ok('a half-typed size turns Build it off without a message yet', t.doc.getElementById('bA3Build').disabled && t.text('a3Err') === '');
  t.setInput('[data-a3s="x"]', '', 'change'); ok('once the field is left, it asks for a number with a point', /with a point for decimals/.test(t.text('a3Err')));
  t.setInput('[data-a3s="x"]', '2.5'); ok('a good size clears the message', t.a3().ui.dims.x === 2.5 && !t.doc.getElementById('bA3Build').disabled && t.text('a3Err') === '');
  t.setInput('[data-a3s="x"]', '2');
  t.click('#bA3Back'); ok('Back shows the four shapes again with Sphere marked', !t.hidden('a3Step1') && sel(t, '[data-a3k].on').map(function (b) { return b.getAttribute('data-a3k'); }).join() === 'sphere');
  t.click('[data-a3k="box"]'); ok('another shape starts on its own sizes', fieldsOf(t) === 'x=1,y=0.5,z=0.5');
  t.click('#bA3Back'); t.click('[data-a3k="sphere"]'); ok('the size typed for the sphere is still there', fieldsOf(t) === 'x=2');
  t.click('#bA3Build');
  ok('Build it closes the screen and opens the solids screen on the shape', t.hidden('add3') && t.ui().on && t.S().id === 'own' && t.doc.getElementById('app').classList.contains('m3s'));
  ok('it is a sphere of 2 m', JSON.stringify(t.api().shape()) === JSON.stringify({ k: 'sphere', x: 2, y: 2, z: 2 }) && /^Sphere 2 m across$/.test(t.ex().sub), t.ex().sub);
  ok('it starts held below and pushed on top', t.cfg().sup.Bottom === 'fix' && t.cfg().loads[0].r === 'Top' && t.cfg().loads[0].v === 10e3);
  ok('Solve gives a result', t.api().solve() === true && !!t.ui().result && t.ui().result.maxU > 0);
  ok('a named face can be tapped', (function () { t.api().setMode('view'); var p = t.regionXY('Top'); return !!p; })());
  ok('Add 3D shows on the solids screen beside 2D sketch', shown('bA3') && shown('bSBack') && !shown('b3Open'));
  t.click('#bSExamples');
  ok('the sheet now offers My shape and Change its sizes, and tells the shape', !t.hidden('bSOwn') && !t.hidden('bSOwnEdit') && t.doc.getElementById('bSOwn').classList.contains('cur') && /^Sphere 2 m across\. /.test(t.text('exSSub')), t.text('exSSub'));
  ok('the list of examples above it is still the eight', sel(t, '#exSList [data-exs]').length === 8);
  t.click('#bSOwnEdit');
  ok('Change its sizes opens the sizes step with the shape as it is', !t.hidden('add3') && !t.hidden('a3Step2') && fieldsOf(t) === 'x=2' && t.hidden('modelS') && t.text('bA3Back') === 'Other shape');
  t.setInput('[data-a3s="x"]', '0.5'); t.click('#bA3Build');
  ok('a new size rebuilds the shape on its starting set-up', t.api().shape().x === 0.5 && /^Sphere 0.5 m across/.test(t.ex().sub) && t.cfg().sup.Bottom === 'fix' && !t.ui().result);
  t.cfg().sup.Left = 'fix'; t.cfg().loads[0].v = 5e3;
  t.a3().open('edit'); t.click('#bA3Build');
  ok('building the same sizes again keeps what was set on it', t.cfg().sup.Left === 'fix' && t.cfg().loads[0].v === 5e3);
  t.a3().open('edit'); t.setInput('[data-a3s="x"]', '0.6'); t.click('#bA3Build');
  ok('another size puts supports and loads back to the start, and says so', !t.cfg().sup.Left && t.cfg().loads[0].v === 10e3 && /back to the starting set-up/.test(t.text('toastS')) && !t.hidden('toastS'), t.text('toastS'));
  t.a3().open('edit'); t.setInput('[data-a3s="x"]', '0.5'); t.click('#bA3Build');
  var lo = Infinity, hi = -Infinity, P = t.ex().model.X; for (var i = 0; i < P.length; i += 3) { lo = Math.min(lo, P[i]); hi = Math.max(hi, P[i]); }
  close('the mesh is 0.5 m across', hi - lo, 0.5, 1e-9);
  await t.wait(450);
  var saved = JSON.parse(t.win.localStorage.getItem(KEY));
  ok('the shape is saved with the rest', saved.id === 'own' && saved.shape && saved.shape.k === 'sphere' && saved.shape.x === 0.5, JSON.stringify(saved.shape));

  /* a cylinder, added from the solids screen */
  t.click('#bSExamples'); t.click('#modelS [data-a3="new"]');
  ok('Add a shape in the solids sheet opens the four shapes', !t.hidden('add3') && !t.hidden('a3Step1') && t.hidden('modelS'));
  t.click('[data-a3k="cylinder"]');
  ok('a cylinder asks for a diameter and a height', fieldsOf(t) === 'x=0.5,z=1' && sel(t, '#a3Fields .field > span:first-child').map(function (x) { return x.textContent; }).join() === 'Diameter,Height, along Z' && !t.doc.getElementById('swA3Keep').parentNode.hidden);
  t.setInput('[data-a3s="x"]', '0.3'); t.setInput('[data-a3s="z"]', '1.5');
  ok('its depth follows the diameter', (d = t.a3().ui.dims).x === 0.3 && d.y === 0.3 && d.z === 1.5);
  t.setInput('[data-a3s="z"]', '3.3'); ok('a cylinder too slim to mesh well cannot be built', t.doc.getElementById('bA3Build').disabled && /10 times for a cylinder/.test(t.text('a3Err')));
  t.setInput('[data-a3s="z"]', '1.5');
  t.doc.getElementById('swA3Keep').checked = true; t.doc.getElementById('swA3Keep').dispatchEvent(new t.win.Event('change', { bubbles: true }));
  t.setInput('[data-a3s="x"]', '0.6');
  ok('with Keep the proportions on, a new diameter scales the height', (d = t.a3().ui.dims).x === 0.6 && d.y === 0.6 && Math.abs(d.z - 3) < 1e-9 && fieldsOf(t) === 'x=0.6,z=3');
  t.setInput('[data-a3s="x"]', '0.3');
  t.click('#bA3Build');
  ok('it builds a cylinder with a top, a bottom and a side', t.api().shape().k === 'cylinder' && /^Cylinder 0.3 m across, 1.5 m high$/.test(t.ex().sub) && t.ex().regions.map(function (r) { return r.name; }).join() === 'Top,Bottom,Side', t.ex().sub);
  ok('another kind of shape puts the set-up back to the start', t.cfg().sup.Bottom === 'fix' && !t.cfg().sup.Left && t.cfg().loads[0].r === 'Top' && t.cfg().loads[0].d[0] === 1);
  ok('Solve shows the two textbook answers for a post', t.api().solve() === true && t.ui().result.checks.length === 2, String(t.ui().result && t.ui().result.checks.length));
  ok('its three faces can be tapped', (function () { t.api().setMode('view'); return !!t.regionXY('Top') && !!t.regionXY('Side'); })());

  /* a box and an ellipsoid */
  t.click('#bA3'); t.click('[data-a3k="box"]');
  t.setInput('[data-a3s="y"]', ''); t.setInput('[data-a3s="x"]', '1.23456');
  ok('typing one size leaves the other fields as typed and keeps all the digits', t.doc.querySelector('[data-a3s="y"]').value === '' && t.a3().ui.dims.x === 1.23456 && t.doc.getElementById('bA3Build').disabled);
  t.setInput('[data-a3s="x"]', '2'); t.setInput('[data-a3s="y"]', '0.2'); t.setInput('[data-a3s="z"]', '0.4');
  ok('each size of a box is typed alone', JSON.stringify(t.a3().ui.dims) === JSON.stringify({ x: 2, y: 0.2, z: 0.4 }));
  t.setInput('[data-a3s="y"]', '0.05'); ok('a box too thin to mesh well cannot be built', t.doc.getElementById('bA3Build').disabled && /20 times/.test(t.text('a3Err')));
  t.setInput('[data-a3s="y"]', '0.2'); t.click('#bA3Build');
  ok('the box is built with the sizes asked for', JSON.stringify(t.api().shape()) === JSON.stringify({ k: 'box', x: 2, y: 0.2, z: 0.4 }) && /^Box 2 x 0.2 x 0.4 m$/.test(t.ex().sub), t.ex().sub);
  ok('and shows the beam answers after Solve', t.api().solve() === true && t.ui().result.checks.length === 2);
  t.a3().open('edit'); ok('Change its sizes shows the box', fieldsOf(t) === 'x=2,y=0.2,z=0.4' && t.text('a3Title') === 'Sizes of the box');
  t.click('#bA3Back'); t.click('[data-a3k="ellipsoid"]'); t.setInput('[data-a3s="x"]', '2'); t.setInput('[data-a3s="y"]', '1'); t.setInput('[data-a3s="z"]', '0.5'); t.click('#bA3Build');
  ok('Other shape swaps the box for an ellipsoid', JSON.stringify(t.api().shape()) === JSON.stringify({ k: 'ellipsoid', x: 2, y: 1, z: 0.5 }) && /^Ellipsoid 2 x 1 x 0.5 m$/.test(t.ex().sub) && t.api().solve() === true);
  ok('no errors on the way', t.errors.length === 0, t.errors.join(' | '));
  await t.wait(450);
  var store = {}; store[KEY] = t.win.localStorage.getItem(KEY);
  t.close();

  /* what was saved comes back */
  t = page({ storage: store }); await t.wait(30);
  ok('after a reload the 2D screen offers nothing odd and the shape is remembered', t.errors.length === 0 && JSON.stringify(t.api().shape()) === JSON.stringify({ k: 'ellipsoid', x: 2, y: 1, z: 0.5 }), JSON.stringify(t.api().shape()));
  t.close();
  store[KEY] = JSON.stringify(Object.assign(JSON.parse(store[KEY]), { shape: { k: 'cylinder', x: 0.4, y: 9, z: 1.2 } }));
  t = page({ storage: store }); await t.wait(30);
  ok('a saved cylinder comes back round', t.errors.length === 0 && JSON.stringify(t.api().shape()) === JSON.stringify({ k: 'cylinder', x: 0.4, y: 0.4, z: 1.2 }) && /^Cylinder 0.4 m across, 1.2 m high$/.test(t.ex().sub), t.errors.join(' | '));
  t.close();
  store[KEY] = JSON.stringify(Object.assign(JSON.parse(store[KEY]), { shape: { k: 'box', x: 1, y: 1e-9, z: 1 } }));
  t = page({ storage: store }); await t.wait(30);
  ok('a saved shape that cannot be built falls back to the starting box', t.errors.length === 0 && t.S().id === 'own' && t.api().shape() === null && /^Box 1 x 0.25 x 0.25 m/.test(t.ex().sub), t.errors.join(' | '));
  t.close();
  t = page({ hash: '#own', dark: true }); await t.wait(30);
  ok('a link ending in #own opens the starting box, also in the dark theme', t.errors.length === 0 && t.ui().on && t.S().id === 'own');
  t.click('#bA3'); t.click('[data-a3k="cylinder"]'); t.click('#bA3Build');
  ok('the screen works in the dark theme', t.api().shape().k === 'cylinder' && t.errors.length === 0, t.errors.join(' | '));
  t.close();

  console.log(pass + ' passed, ' + failn + ' failed');
  process.exit(failn ? 1 : 0);
})().catch(function (e) { console.log('FAIL the test stopped: ' + (e && e.stack || e)); process.exit(1); });
