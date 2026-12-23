/* Photo to 3D: stands a shape upright and measures it.
   The network builds the shape as the camera saw it: x towards the camera, y to the right, z up in the picture. A photo from above therefore gives a shape that leans towards the camera.
   Three angles in degrees bring it upright: lean (the phone was held askew), tilt (how far from above the photo was taken) and turn (which way its front faces). */
globalThis.P3DSize = (function () {
  'use strict';
  var RAD = Math.PI / 180;
  /* The turning that belongs to the three angles, as nine numbers, row by row. The rows are the directions of depth, width and height in the shape as it was built. */
  function matrix(p) {
    var a = Math.cos(p.lean * RAD), b = Math.sin(p.lean * RAD), c = Math.cos(p.tilt * RAD), d = Math.sin(p.tilt * RAD), e = Math.cos(p.turn * RAD), f = Math.sin(p.turn * RAD);
    var X = [c, -d * b, -d * a], Y = [0, a, -b], Z = [d, c * b, c * a];
    return [e * X[0] + f * Y[0], e * X[1] + f * Y[1], e * X[2] + f * Y[2], e * Y[0] - f * X[0], e * Y[1] - f * X[1], e * Y[2] - f * X[2], Z[0], Z[1], Z[2]];
  }
  function turned(V, m) {
    var o = new Float32Array(V.length), i; for (i = 0; i < V.length; i += 3) { var x = V[i], y = V[i + 1], z = V[i + 2]; o[i] = m[0] * x + m[1] * y + m[2] * z; o[i + 1] = m[3] * x + m[4] * y + m[5] * z; o[i + 2] = m[6] * x + m[7] * y + m[8] * z; } return o;
  }
  function box(V) { var lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], i, k; for (i = 0; i < V.length; i++) { k = i % 3; if (V[i] < lo[k]) lo[k] = V[i]; if (V[i] > hi[k]) hi[k] = V[i]; } return { lo: lo, hi: hi, depth: hi[0] - lo[0], width: hi[1] - lo[1], height: hi[2] - lo[2] }; }
  /* The way it most likely stands. Most things that are made have large faces that lie level or stand upright, so the tilt with the most of such faces is taken.
     sure: how much better that tilt is than the others, 1 for no better (a ball has no upright). */
  function level(M, lean, near) {   // near: a tilt that is known roughly, so only the 12 degrees round it are looked at, and then a lean to the side as well
    var n = M.T.length / 3, F = new Float64Array(4 * n), i, k, t, best = -Infinity, tilt = 0, sum = 0, many = 0; lean = lean || 0;
    for (i = 0; i < n; i++) {
      var a = 3 * M.T[3 * i], b = 3 * M.T[3 * i + 1], c = 3 * M.T[3 * i + 2], V = M.V, p = [V[b] - V[a], V[b + 1] - V[a + 1], V[b + 2] - V[a + 2]], q = [V[c] - V[a], V[c + 1] - V[a + 1], V[c + 2] - V[a + 2]];
      var N = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]], l = Math.hypot(N[0], N[1], N[2]); if (l) for (k = 0; k < 3; k++) F[4 * i + k] = N[k] / l; F[4 * i + 3] = l;
    }
    function score(t, a) {
      var m = matrix({ lean: a === undefined ? lean : a, tilt: t, turn: 0 }), s = 0, i; for (i = 0; i < 4 * n; i += 4) { var c = Math.abs(m[6] * F[i] + m[7] * F[i + 1] + m[8] * F[i + 2]); s += F[i + 3] * (Math.exp((c - 1) / 0.01) + 0.5 * Math.exp(-c * c / 0.02)); } return s;
    }
    for (t = near === undefined ? -15 : near - 12; t <= (near === undefined ? 88 : near + 12); t += 1.5) { var s = score(t); sum += s; many++; if (s > best) { best = s; tilt = t; } }
    var mean = sum / many; [0.75, 0.4, 0.2].forEach(function (h) { [-h, h].forEach(function (d) { var s = score(tilt + d); if (s > best) { best = s; tilt += d; } }); });
    if (near !== undefined) [4, 2, 1, 0.5, 0.25].forEach(function (h) { for (var n = 0, moved = true; moved && n < 6; n++) { moved = false; [[h, 0], [-h, 0], [0, h], [0, -h]].forEach(function (d) { if (Math.abs(lean + d[1]) > 10) return; var s = score(tilt + d[0], lean + d[1]); if (s > best) { best = s; tilt += d[0]; lean += d[1]; moved = true; } }); } });
    return { lean: lean, tilt: tilt, turn: front(M, lean, tilt), sure: near === undefined && (tilt < -5 || tilt > 70) ? 1 : best / mean };   // a photo from below or from straight above is rare, so such an answer is left to the person
  }
  /* The way its front faces, at most 45 degrees round, so width stays what goes across the picture: along its flat sides when it has them, and otherwise along its longest direction seen from above. */
  function front(M, lean, tilt) {
    var V = turned(M.V, matrix({ lean: lean, tilt: tilt, turn: 0 })), F = [], best = -Infinity, turn = 0, sum = 0, a, i, A = 0, cx = 0, cy = 0, xx = 0, yy = 0, xy = 0;
    for (i = 0; i < M.T.length; i += 3) {
      var o = 3 * M.T[i], p = 3 * M.T[i + 1], q = 3 * M.T[i + 2], ux = V[p] - V[o], uy = V[p + 1] - V[o + 1], uz = V[p + 2] - V[o + 2], wx = V[q] - V[o], wy = V[q + 1] - V[o + 1], wz = V[q + 2] - V[o + 2];
      var nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, l = Math.hypot(nx, ny, nz), h = Math.hypot(nx, ny), x = (V[o] + V[p] + V[q]) / 3, y = (V[o + 1] + V[p + 1] + V[q + 1]) / 3;
      if (l && h > 0.7 * l) F.push(nx / h, ny / h, l); A += l; cx += l * x; cy += l * y; xx += l * x * x; yy += l * y * y; xy += l * x * y;
    }
    for (a = -45; a < 45; a += 1) {
      var c = Math.cos(a * RAD), s = Math.sin(a * RAD), v = 0; for (i = 0; i < F.length; i += 3) { var d = Math.min(Math.abs(c * F[i] + s * F[i + 1]), Math.abs(c * F[i + 1] - s * F[i])); v += F[i + 2] * Math.exp(-d * d / 0.02); }
      sum += v; if (v > best) { best = v; turn = a; }
    }
    if (best > 1.3 * sum / 90) return turn;
    cx /= A; cy /= A; a = Math.atan2(2 * (xy / A - cx * cy), xx / A - cx * cx - yy / A + cy * cy) / 2 / RAD; return Math.round(a >= 45 ? a - 90 : a < -45 ? a + 90 : a);
  }
  /* A little closer still: the turn within 5 degrees of it at which the box round the shape is the smallest, seen from above. */
  function snug(V, pose) {
    var best = Infinity, turn = pose.turn, d; for (d = -5; d <= 5; d += 0.5) { var b = box(turned(V, matrix({ lean: pose.lean, tilt: pose.tilt, turn: pose.turn + d }))), a = b.width * b.depth * (1 + 2e-3 * Math.abs(d)); if (a < best) { best = a; turn = pose.turn + d; } } return { lean: pose.lean, tilt: pose.tilt, turn: turn };
  }
  /* A length as people write it: three digits that count. */
  function text(v) { if (!(v > 0)) return '0'; var d = Math.max(0, 2 - Math.floor(Math.log10(v))); return String(+v.toFixed(Math.min(4, d))); }
  /* What was typed: 1.2 or 1,2 or 1 200 or 1,200. */
  function number(s) { s = s.replace(/[\s\u00a0']/g, ''); if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, ''); var v = parseFloat(s.replace(',', '.')); return v > 0 && isFinite(v) ? v : 0; }
  return { matrix: matrix, turned: turned, box: box, level: level, front: front, snug: snug, text: text, number: number };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = globalThis.P3DSize;
