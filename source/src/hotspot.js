/* The hot spots of the 3D screens, shared by the floater and the plates, shells and solids: how far the colours of the Auto range go,
   from where the highest stress can be seen, the pin that marks it and the way the view goes to it. */
var FEMHot = (function () {
  'use strict';
  var SHARE = 0.99, BINS = 4096;
  /* The size that SHARE of the surface stays below. V: a value at each point (NaN: none there), W: the area each one stands for, n: how many.
     Counted in 4096 steps up to the largest, then once more inside the step it falls in: no sorting, and exact to a part in ten million of the largest. */
  var bin = new Float64Array(BINS);
  function below(V, W, n, share) {
    var top = 0, all = 0, i, v, k, lo = 0, step, left, turn;
    for (i = 0; i < n; i++) { v = V[i] < 0 ? -V[i] : V[i]; if (v === v && W[i] > 0) { all += W[i]; if (v > top) top = v; } }
    if (!(top > 0 && all > 0 && isFinite(top))) return 0;
    left = (1 - (share || SHARE)) * all; step = top / BINS;
    for (turn = 0; turn < 2; turn++) {
      bin.fill(0);
      for (i = 0; i < n; i++) { v = V[i] < 0 ? -V[i] : V[i]; if (!(v === v && W[i] > 0)) continue; k = Math.floor((v - lo) / step); if (turn && (k < 0 || k > BINS || (k === BINS && lo + BINS * step < top * (1 - 1e-12)))) continue; bin[k < BINS ? k : BINS - 1] += W[i]; }
      for (k = BINS - 1; k > 0 && left >= bin[k]; k--) left -= bin[k];   // down from the top, until the share above is used up
      lo += k * step; if (!turn) step /= BINS;
    }
    return Math.min(top, lo + step);
  }

  /* ---------- from where a point can be seen ----------
     q: p the point, n the way its surface looks (one: seen from that side only, as on a solid), d the way to the eye now, size of the model, near: how much round the point should be free,
     box: [[x0, x1], ...], sets: the triangles that can cover it, { P: coordinates, T: three points each, cut: a mark for each that the section plane cuts, or true for all of them }.
     Gives { az, el, clip }: clip null, or { axis, sgn, at } where the point lies inside and only a section plane shows it. Null: no way was found. */
  function dirOf(az, el) { var c = Math.cos(el); return [c * Math.cos(az), c * Math.sin(az), Math.sin(el)]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  /* how much of the point and of four spots round it is free along d: 0 when the point itself is covered, else 1 to 5 */
  function free(q, d, az, el, clip, U, V, Z) {
    var r = [-Math.sin(az), Math.cos(az), 0], u = [-Math.sin(el) * Math.cos(az), -Math.sin(el) * Math.sin(az), Math.cos(el)], w = q.near, far = 1.5 * w, tiny = 1e-4 * q.size, i, j, s, open = [1, 1, 1, 1, 1], SX = [0, w, -w, 0, 0], SY = [0, 0, 0, w, -w];
    for (s = 0; s < q.sets.length; s++) {
      var S = q.sets[s], P = S.P, T = S.T, np = P.length / 3, x = U[s], y = V[s], z = Z[s], all = S.cut === true;
      for (i = 0, j = 0; i < np; i++, j += 3) { var a = P[j] - q.p[0], b = P[j + 1] - q.p[1], c = P[j + 2] - q.p[2]; x[i] = a * r[0] + b * r[1]; y[i] = a * u[0] + b * u[1] + c * u[2]; z[i] = a * d[0] + b * d[1] + c * d[2]; }
      for (i = 0; i < T.length; i += 3) {
        var A = T[i], B = T[i + 1], C = T[i + 2], xa = x[A], xb = x[B], xc = x[C], ya = y[A], yb = y[B], yc = y[C];
        if ((xa > w && xb > w && xc > w) || (xa < -w && xb < -w && xc < -w) || (ya > w && yb > w && yc > w) || (ya < -w && yb < -w && yc < -w) || (z[A] <= tiny && z[B] <= tiny && z[C] <= tiny)) continue;
        var area = (xb - xa) * (yc - ya) - (yb - ya) * (xc - xa); if (area < 1e-12 * w * w && area > -1e-12 * w * w) continue;
        for (j = 0; j < 5; j++) {
          if (!open[j]) continue;
          var w1 = ((SX[j] - xa) * (yc - ya) - (SY[j] - ya) * (xc - xa)) / area, w2 = ((xb - xa) * (SY[j] - ya) - (yb - ya) * (SX[j] - xa)) / area;
          if (w1 < 0 || w2 < 0 || w1 + w2 > 1) continue;
          var t = z[A] + w1 * (z[B] - z[A]) + w2 * (z[C] - z[A]); if (t <= (j ? far : tiny)) continue;
          if (clip && (all || (S.cut && S.cut[i / 3])) && clip.sgn * (q.p[clip.axis] + t * d[clip.axis] + SX[j] * r[clip.axis] + SY[j] * u[clip.axis] - clip.at) > 0) continue;   // cut away
          open[j] = 0; if (!j) return 0;
        }
      }
    }
    return open[0] + open[1] + open[2] + open[3] + open[4];
  }
  function look(q) {
    var U = [], V = [], Z = [], ways = [], best = null, i, j, a, s;
    q.sets.forEach(function (S) { var n = S.P.length / 3; U.push(new Float32Array(n)); V.push(new Float32Array(n)); Z.push(new Float32Array(n)); });
    function way(az, el) { var d = dirOf(az, el); ways.push({ az: az, el: el, d: d }); }
    var e0 = Math.asin(Math.max(-1, Math.min(1, q.d[2]))), a0 = Math.atan2(q.d[1], q.d[0]); way(a0, e0);
    [0.44, 0.1, 0.9, -0.42, -0.9, 1.35, -1.35].forEach(function (el) { for (i = 0; i < 16; i++) way(a0 + i * Math.PI / 8, el); });
    /* the best of the ways that see it: facing its surface, near the way it is seen now, not from far above or below */
    function pick(clip) {
      var L = ways.map(function (w) {
        var f = q.n ? dot(q.n, w.d) : 0.5, c = clip ? clip.sgn * w.d[clip.axis] : 1; if (!q.one) f = Math.abs(f);
        return { w: w, s: (q.one && f < 0.05) || c < 0.15 ? -9 : 0.5 * Math.min(f, 0.8) + 0.35 * dot(q.d, w.d) + (clip ? 0.3 * Math.min(c, 0.7) : 0) - 0.12 * Math.abs(w.el - 0.3) };
      }).filter(function (o) { return o.s > -9; }).sort(function (x, y) { return y.s - x.s; }), got = null, k, m;
      for (k = 0; k < L.length; k++) {
        m = free(q, L[k].w.d, L[k].w.az, L[k].w.el, clip, U, V, Z); if (!m) continue;
        if (m >= 4) return { az: L[k].w.az, el: L[k].w.el, clip: clip, s: L[k].s };   // seen, with what is round it
        if (!got || m > got.m) got = { az: L[k].w.az, el: L[k].w.el, clip: clip, s: L[k].s - 1, m: m };
      }
      return got;
    }
    best = pick(null); if (best && !(best.m < 3)) return best;
    for (a = 0; a < 3; a++) for (j = 0; j < 2; j++) {
      s = j ? -1 : 1; var ext = q.box[a][1] - q.box[a][0]; if (!(ext > 1e-6 * q.size)) continue;
      var off = s * (q.box[a][j ? 0 : 1] - q.p[a]), g; if (!(off > 1e-4 * ext)) continue;   // how much of the model lies on that side
      g = pick({ axis: a, sgn: s, at: q.p[a] + s * Math.min(0.02 * ext, q.near, 0.5 * off) }); if (g) g.s -= 0.8 * off / ext;   // the less is cut away, the better
      if (g && (!best || g.s > best.s)) best = g;
    }
    return best;
  }

  /* ---------- the view goes to another one, in half a second ----------
     cam: { az, el, s, ox, oy } as it is, which is changed; v: the turn and scale to reach, and either the place of the model's zero on the screen (ox, oy) or the place where the
     point `to` of the model comes to lie (x, y). Gives a function of the time that takes one step and tells whether there is more to come. */
  function flight(cam, v, to, t0) {
    function at(c) { var ca = Math.cos(c.az), sa = Math.sin(c.az), ce = Math.cos(c.el), se = Math.sin(c.el); return [c.s * (-sa * to[0] + ca * to[1]), -c.s * (-se * ca * to[0] - se * sa * to[1] + ce * to[2])]; }
    var a = { az: cam.az, el: cam.el, s: cam.s }, pa = at(a), pb = at(v), x0 = cam.ox + pa[0], y0 = cam.oy + pa[1], x1 = v.x === undefined ? v.ox + pb[0] : v.x, y1 = v.y === undefined ? v.oy + pb[1] : v.y;
    var turn = Math.atan2(Math.sin(v.az - a.az), Math.cos(v.az - a.az));   // the short way round
    return function (now) {
      var t = Math.max(0, Math.min(1, (now - t0) / 500)), k = t < 1 ? t * t * (3 - 2 * t) : 1, p;
      cam.az = a.az + k * turn; cam.el = a.el + k * (v.el - a.el); cam.s = a.s * Math.pow(v.s / a.s, k); p = at(cam);
      cam.ox = x0 + k * (x1 - x0) - p[0]; cam.oy = y0 + k * (y1 - y0) - p[1]; return t < 1;
    };
  }

  /* the pin, with its point at x, y: faint where that place is hidden. PINH: how high its head sits */
  var PINR = 6.5, PINH = 17;
  function pin(ctx, x, y, seen, col, halo) {
    var r = PINR, h = PINH, P = Math.PI;
    ctx.globalAlpha = seen ? 1 : 0.55; ctx.setLineDash([]); ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x - r, y - h + r + 3, x - r, y - h); ctx.arc(x, y - h, r, P, 2 * P); ctx.quadraticCurveTo(x + r, y - h + r + 3, x, y); ctx.closePath();
    ctx.strokeStyle = halo; ctx.lineWidth = 4; ctx.stroke(); ctx.fillStyle = col; ctx.fill(); ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(x, y - h, 2.6, 0, 2 * P); ctx.fill(); ctx.globalAlpha = 1;
  }
  /* the line under its value */
  function words(back, seen, what) { return back ? 'tap to go back' : what + (seen ? ', tap to zoom in' : ', hidden: tap to see'); }
  /* the boxes that take a tap: the label's [x0, y0, x1, y1] and the pin itself */
  function boxes(b, x, y) { return [[b[0] - 6, b[1] - 6, b[2] + 6, b[3] + 6], [x - 14, y - PINH - 14, x + 14, y + 4]]; }
  function hit(L, x, y) { return !!L && L.some(function (b) { return x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]; }); }
  var INSIDE = 'The highest stress lies inside, so the section plane opens the model there. Tap the pin again to go back.', NOWAY = 'No side shows this point freely. Turn the model, or move the section plane.';
  return { SHARE: SHARE, below: below, look: look, dirOf: dirOf, flight: flight, pin: pin, PINR: PINR, PINH: PINH, words: words, boxes: boxes, hit: hit, INSIDE: INSIDE, NOWAY: NOWAY };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = FEMHot;
