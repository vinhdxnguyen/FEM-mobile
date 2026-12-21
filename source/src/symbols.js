/* FEM Sketch: the symbols of supports and springs, drawn the same way on every screen.
   FEMSym.draw(ctx, type, x, y, o) draws one on a 2D canvas at the screen point (x, y) that it holds, in screen pixels:
     fixed   a bar across, hatched behind: held in every way
     pin     a triangle on a hatched bar: held in place, free to turn
     roller  a triangle on two wheels and a bar: held only across the bar
     guide   two hatched rails along o.dir, wide apart: held across them, free along them (a roller or pin at the same point shows between them)
     spring  a coil along o.dir to a hatched bar: a spring to the ground
     water   a coil along o.dir that stands on two waves: a spring of water under a floating body
   o.dir is the unit screen direction from the point to the ground (for guide: the free direction); straight down if left out.
   o.col colours it, o.bg fills the triangles, and o.halo, if given, is drawn wide under it so that it reads on top of a model. */
(function () {
  'use strict';
  var PI = Math.PI;
  function draw(ctx, type, x, y, o) {
    o = o || {};
    var d = o.dir || [0, 1], L = Math.hypot(d[0], d[1]);
    if (!(L > 1e-9)) { d = [0, 1]; L = 1; }
    var ux = d[0] / L, uy = d[1] / L, vx = -uy, vy = ux, col = o.col || '#0f766e', bg = o.bg || o.halo || '#ffffff';
    function at(t, w) { return [x + ux * t + vx * w, y + uy * t + vy * w]; }
    function mv(t, w) { var p = at(t, w); ctx.moveTo(p[0], p[1]); }
    function ln(t, w) { var p = at(t, w); ctx.lineTo(p[0], p[1]); }
    function hatch(t, side, len) { for (var k = -2; k <= 2; k++) { mv(t, k * 6.5); ln(t + (len || 6), k * 6.5 - 4 * side); } }
    /* each part: its path, how wide, and whether it is filled */
    var parts = [];
    function part(w, path, fill) { parts.push({ w: w, path: path, fill: fill }); }
    if (type === 'fixed') {
      part(4, function () { mv(0, -15); ln(0, 15); });
      part(1.5, function () { hatch(0, 1, 8); });
    } else if (type === 'pin' || type === 'roller') {
      var H = 15, B = 10, g = type === 'pin' ? H : H + 8;
      part(2, function () { mv(0, 0); ln(H, B); ln(H, -B); ctx.closePath(); }, bg);
      if (type === 'roller') part(2, function () { [-5, 5].forEach(function (w) { var p = at(H + 4, w); ctx.moveTo(p[0] + 3, p[1]); ctx.arc(p[0], p[1], 3, 0, 2 * PI); }); });
      part(2, function () { mv(g, 15); ln(g, -15); });
      if (type === 'pin') part(1.5, function () { hatch(g, 1); });
    } else if (type === 'guide') {
      [-1, 1].forEach(function (s) {
        part(2, function () { mv(-12, 14 * s); ln(12, 14 * s); });
        part(1.5, function () { for (var k = -1; k <= 1; k++) { mv(k * 7, 14 * s); ln(k * 7 - 4, 19 * s); } });
      });
    } else if (type === 'spring' || type === 'water') {
      part(2, function () {
        mv(0, 0); ln(4, 0);
        for (var k = 0; k < 4; k++) ln(7 + 5 * k, k % 2 ? -5 : 5);
        ln(25, 0); ln(28, 0);
      });
      if (type === 'spring') { part(2, function () { mv(28, 12); ln(28, -12); }); part(1.5, function () { for (var k = -1; k <= 1; k++) { mv(28, 6 * k); ln(33, 6 * k - 4); } }); }
      else part(2, function () {
        for (var j = 0; j < 2; j++) { var t = 31 + 6 * j; mv(t, -11); ctx.quadraticCurveTo.apply(ctx, at(t - 5, -7).concat(at(t, -3.5))); ctx.quadraticCurveTo.apply(ctx, at(t + 5, 0).concat(at(t, 3.5))); ctx.quadraticCurveTo.apply(ctx, at(t - 5, 7).concat(at(t, 11))); }
      });
    } else return false;
    ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.setLineDash([]);
    if (o.halo) parts.forEach(function (p) { ctx.beginPath(); p.path(); ctx.strokeStyle = o.halo; ctx.lineWidth = p.w + 2.6; ctx.stroke(); });
    parts.forEach(function (p) { ctx.beginPath(); p.path(); if (p.fill) { ctx.fillStyle = p.fill; ctx.fill(); } ctx.strokeStyle = col; ctx.lineWidth = p.w; ctx.stroke(); });
    if (o.halo) { ctx.fillStyle = o.halo; ctx.beginPath(); ctx.arc(x, y, 4.6, 0, 2 * PI); ctx.fill(); }
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, 3, 0, 2 * PI); ctx.fill();   // the point it holds
    ctx.restore();
    return true;
  }
  var api = { draw: draw, TYPES: ['fixed', 'pin', 'roller', 'guide', 'spring', 'water'] };
  if (typeof window !== 'undefined') window.FEMSym = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
