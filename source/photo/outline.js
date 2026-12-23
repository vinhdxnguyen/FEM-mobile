/* FEM Sketch photo outline: finds the objects in a picture and fits the outline of each with straight sides and circular arcs.
   Pure functions, no DOM and no page state: pixels in, outline data out. The picture never leaves this code.
   Picture coordinates: x to the right, y down, in pixels of the picture that was given, (0, 0) at its top left corner.

   scan(img)            img = { data: RGBA bytes, width, height }. Returns { version, unit: 'px', width, height, objects }.
                        Each object: { id, area, box, cut, holes, rings, tol, contour, outline, err }. holes is how many were seen, rings
                        the outline of each.
   at(scan, x, y)       the object under a point; where none was found there, the object is searched from that point's colour.
   hole(scan, o, x, y)  the outline of what lies round a point inside the outline o: a hole that a busy picture did not show by itself.
   part(scan, x, y)     always that search from the point's colour: one of two objects that touch and differ in colour.
   cutout(scan, m, w, h)  the object that a rough cut-out shows, m = w x h numbers from 0 to 1 over the whole picture, with its edge laid onto the photo's.
   fit(contour, tol)    lines and arcs through a traced contour: { pts, sweep }. Side k runs from pts[k] to pts[k + 1] (the last one
                        back to pts[0]). sweep[k] is 0 for a straight side, else the angle in radians that the arc turns through,
                        positive when the angle atan2(y, x) about its centre grows.
   square(outline)      turns a nearly upright outline upright and makes nearly level and nearly plumb sides exactly so.
   sample(outline, n)   the outline as a closed row of points, n to a full turn of an arc.
   toMetres(outline, k) k metres per pixel: the outline with y up, its lower left corner at (0, 0): { version, unit: 'm', pts, sweep }. */
var FEMPhoto = (function () {
  'use strict';
  var VERSION = 1, hyp = Math.hypot, PI = Math.PI;
  var SIDE = 400;        // the longest side of the picture the search works on, in pixels
  var MAXOBJ = 8;        // at most this many objects are offered

  /* ---------- the picture, made small ---------- */
  /* Whole blocks of f x f pixels are averaged, which also takes out most of the camera noise. */
  function shrink(img, side) {
    var W = img.width, H = img.height, f = Math.max(1, Math.ceil(Math.max(W, H) / side));
    var w = Math.floor(W / f), h = Math.floor(H / f), n = w * h, D = img.data;
    var r = new Float32Array(n), g = new Float32Array(n), b = new Float32Array(n), k = 1 / (f * f);
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var sr = 0, sg = 0, sb = 0;
      for (var j = 0; j < f; j++) {
        var o = ((y * f + j) * W + x * f) * 4;
        for (var i = 0; i < f; i++, o += 4) { sr += D[o]; sg += D[o + 1]; sb += D[o + 2]; }
      }
      var q = y * w + x; r[q] = sr * k; g[q] = sg * k; b[q] = sb * k;
    }
    return { w: w, h: h, f: f, ch: [blur(r, w, h), blur(g, w, h), blur(b, w, h)] };
  }
  function blur(a, w, h) {
    var t = new Float32Array(w * h), o = new Float32Array(w * h), x, y, q;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) { q = y * w + x; t[q] = (a[y * w + (x > 0 ? x - 1 : x)] + a[q] + a[y * w + (x < w - 1 ? x + 1 : x)]) / 3; }
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) { q = y * w + x; o[q] = (t[(y > 0 ? y - 1 : y) * w + x] + t[q] + t[(y < h - 1 ? y + 1 : y) * w + x]) / 3; }
    return o;
  }

  /* ---------- the background ---------- */
  /* Solves A x = b for a small dense system, in place. */
  function solveSmall(A, b, n) {
    for (var c = 0; c < n; c++) {
      var p = c, r, k;
      for (r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      if (Math.abs(A[p][c]) < 1e-12) return null;
      var t = A[c]; A[c] = A[p]; A[p] = t; var tb = b[c]; b[c] = b[p]; b[p] = tb;
      for (r = c + 1; r < n; r++) { var m = A[r][c] / A[c][c]; for (k = c; k < n; k++) A[r][k] -= m * A[c][k]; b[r] -= m * b[c]; }
    }
    var x = new Array(n);
    for (var i = n - 1; i >= 0; i--) { var s = b[i]; for (var j = i + 1; j < n; j++) s -= A[i][j] * x[j]; x[i] = s / A[i][i]; }
    return x;
  }
  function terms(u, v) { return [1, u, v, u * u, u * v, v * v]; }
  /* The background is taken from a band along the four edges: each colour as a smooth surface over the picture (level, slope and
     a bowl shape), so uneven light and dark corners are followed. Edge pixels that do not fit, such as an object that runs out of
     the picture, are left out and the surface is fitted again. */
  function background(p) {
    var w = p.w, h = p.h, bw = Math.max(2, Math.round(0.04 * Math.min(w, h))), S = [], x, y, c, i;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) if (x < bw || y < bw || x >= w - bw || y >= h - bw) S.push(y * w + x);
    /* the smooth surface through the values val(q) of the edge pixels that are kept */
    function surface(keep, val) {
      var A = [], B = [0, 0, 0, 0, 0, 0], j;
      for (j = 0; j < 6; j++) A.push([0, 0, 0, 0, 0, 0]);
      for (j = 0; j < S.length; j++) {
        if (keep && !keep[j]) continue;
        var q = S[j], t = terms(2 * (q % w) / w - 1, 2 * Math.floor(q / w) / h - 1), v = val(q);
        for (var a = 0; a < 6; a++) { B[a] += t[a] * v; for (var d = 0; d < 6; d++) A[a][d] += t[a] * t[d]; }
      }
      return solveSmall(A, B, 6);
    }
    var keep = new Uint8Array(S.length).fill(1), co = null, med = 0;
    for (var round = 0; round < 3; round++) {
      var fitc = [0, 1, 2].map(function (ch) { return surface(keep, function (q) { return p.ch[ch][q]; }); });
      if (!fitc[0] || !fitc[1] || !fitc[2]) break;
      co = fitc;
      var res = new Float32Array(S.length);
      for (i = 0; i < S.length; i++) res[i] = away(p, co, S[i]);
      var sorted = Array.prototype.slice.call(res).sort(function (m, n) { return m - n; });
      med = sorted[Math.floor(sorted.length / 2)];
      var lim = Math.max(3 * med, 8), left = 0;
      for (i = 0; i < S.length; i++) { keep[i] = res[i] <= lim ? 1 : 0; left += keep[i]; }
      if (left < 0.3 * S.length) break;
    }
    var bgm = { co: co, noise: med, cl: null, gain: null };
    if (!co || med <= 10) return bgm;
    /* A patterned background (stripes, tiles): one smooth surface does not fit it. The light is then taken from the brightness of
       all edge pixels and divided out, and the edge colours are sorted into two or three groups. A colour counts as background
       when it is one of the groups, a blend of two (the blurred line where they meet), or a darker shade of those (a shadow). */
    var gain = surface(null, function (q) { return (p.ch[0][q] + p.ch[1][q] + p.ch[2][q]) / 3; });
    if (!gain || !(gain[0] > 1)) return bgm;
    bgm.gain = gain;
    var R = [], cl = [], it, k;
    for (i = 0; i < S.length; i++) R.push(evened(p, gain, S[i]));
    function d2(a, b) { return (a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]) + (a[2] - b[2]) * (a[2] - b[2]); }
    for (var K = 2; K <= 3; K++) {
      cl = [R[0]];
      while (cl.length < K) { var fb = 0, fd = -1; for (i = 0; i < R.length; i += 3) { var near = Infinity; for (k = 0; k < cl.length; k++) near = Math.min(near, d2(R[i], cl[k])); if (near > fd) { fd = near; fb = i; } } cl.push(R[fb]); }
      for (it = 0; it < 8; it++) {
        var sum = cl.map(function () { return [0, 0, 0, 0]; });
        for (i = 0; i < R.length; i++) { var bk = 0, bd = Infinity; for (k = 0; k < K; k++) { var dd = d2(R[i], cl[k]); if (dd < bd) { bd = dd; bk = k; } } sum[bk][0] += R[i][0]; sum[bk][1] += R[i][1]; sum[bk][2] += R[i][2]; sum[bk][3]++; }
        cl = sum.map(function (q, j) { return q[3] ? [q[0] / q[3], q[1] / q[3], q[2] / q[3]] : cl[j]; });
      }
      bgm.cl = cl;
      var dist = R.map(function (r) { return blend(r, cl, 1); }).sort(function (m, n) { return m - n; });
      bgm.noise = dist[Math.floor(dist.length / 2)]; bgm.most = dist[Math.floor(0.97 * dist.length)];
      if (bgm.noise <= 10) break;
    }
    return bgm;
  }
  /* The colour of pixel q less the smooth background there. */
  function diff(p, co, q) {
    var t = terms(2 * (q % p.w) / p.w - 1, 2 * Math.floor(q / p.w) / p.h - 1), o = [0, 0, 0];
    for (var c = 0; c < 3; c++) { var m = 0; for (var a = 0; a < 6; a++) m += co[c][a] * t[a]; o[c] = p.ch[c][q] - m; }
    return o;
  }
  function away(p, co, q) { var d = diff(p, co, q); return hyp(d[0], d[1], d[2]); }
  /* The colour of pixel q with the uneven light divided out. */
  function evened(p, gain, q) {
    var t = terms(2 * (q % p.w) / p.w - 1, 2 * Math.floor(q / p.w) / p.h - 1), g = 0;
    for (var a = 0; a < 6; a++) g += gain[a] * t[a];
    var k = gain[0] / Math.max(g, 0.25 * gain[0]);
    return [p.ch[0][q] * k, p.ch[1][q] * k, p.ch[2][q] * k];
  }
  /* How far a colour is from the nearest background group or blend of two groups, each taken s times as bright. */
  function blend(r, cl, s) {
    var best = Infinity;
    for (var a = 0; a < cl.length; a++) for (var b = a; b < cl.length; b++) {
      var A = [s * cl[a][0], s * cl[a][1], s * cl[a][2]], e = [s * cl[b][0] - A[0], s * cl[b][1] - A[1], s * cl[b][2] - A[2]], L2 = e[0] * e[0] + e[1] * e[1] + e[2] * e[2];
      var t = L2 > 0 ? ((r[0] - A[0]) * e[0] + (r[1] - A[1]) * e[1] + (r[2] - A[2]) * e[2]) / L2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
      var d = hyp(r[0] - A[0] - t * e[0], r[1] - A[1] - t * e[1], r[2] - A[2] - t * e[2]); if (d < best) best = d;
    }
    return best;
  }
  var SHADES = [1, 0.92, 0.84, 0.76, 0.68];
  /* How far pixel q is from the background (d), how much of that a shadow could not have made (off), and whether the pixel
     looks like background in shadow: the same colour, only darker. */
  function judge(p, bg, q) {
    if (bg.cl) {
      var v = evened(p, bg.gain, q), least = Infinity;
      for (var i = 0; i < SHADES.length; i++) { var bd = blend(v, bg.cl, SHADES[i]); if (bd < least) least = bd; }
      return { d: least, off: least, shade: false };
    }
    var d = diff(p, bg.co, q);
    var D = hyp(d[0], d[1], d[2]), b = [p.ch[0][q] - d[0], p.ch[1][q] - d[1], p.ch[2][q] - d[2]], bb = b[0] * b[0] + b[1] * b[1] + b[2] * b[2];
    var s = bb > 0 ? (p.ch[0][q] * b[0] + p.ch[1][q] * b[1] + p.ch[2][q] * b[2]) / bb : 1;
    var off = hyp(p.ch[0][q] - s * b[0], p.ch[1][q] - s * b[1], p.ch[2][q] - s * b[2]);
    return { d: D, off: off, shade: s >= 0.4 && s < 0.985 && off <= Math.max(6, 0.3 * D) };
  }

  /* ---------- object or background ---------- */
  /* Otsu's threshold of the values v[i] for the pixels with on[i] set (all of them when on is null): the split that best parts two groups. */
  function otsu(v, on, top) {
    var H = new Float64Array(256), n = 0, i, k = 255 / (top > 0 ? top : 1);
    for (i = 0; i < v.length; i++) if (!on || on[i]) { H[Math.min(255, Math.floor(v[i] * k))]++; n++; }
    if (!n) return { t: 0, lo: 0, hi: 0, nlo: 0, nhi: 0 };
    var sum = 0; for (i = 0; i < 256; i++) sum += i * H[i];
    var wb = 0, sb = 0, best = -1, bt = 0, blo = 0, bhi = 0, bn = 0;
    for (i = 0; i < 255; i++) {
      wb += H[i]; if (!wb) continue; var wf = n - wb; if (!wf) break;
      sb += i * H[i]; var mb = sb / wb, mf = (sum - sb) / wf, between = wb * wf * (mb - mf) * (mb - mf);
      if (between > best) { best = between; bt = i + 1; blo = mb; bhi = mf; bn = wb; }
    }
    return { t: bt / k, lo: blo / k, hi: bhi / k, nlo: bn, nhi: n - bn };
  }
  /* A pixel takes the side that most of its 3 x 3 neighbourhood is on: single specks and pinholes go. */
  function tidy(M, w, h) {
    var O = new Uint8Array(M);
    for (var y = 1; y < h - 1; y++) for (var x = 1; x < w - 1; x++) {
      var q = y * w + x, s = M[q - w - 1] + M[q - w] + M[q - w + 1] + M[q - 1] + M[q] + M[q + 1] + M[q + w - 1] + M[q + w] + M[q + w + 1];
      O[q] = s >= 5 ? 1 : 0;
    }
    return O;
  }
  /* The connected pieces of a mask, touching sides and corners. Returns for each its pixels, size, box, how many edges of the picture it
     touches and whether it runs right across. */
  function pieces(M, w, h) {
    var L = new Int32Array(w * h), out = [], st = new Int32Array(w * h), q0;
    for (q0 = 0; q0 < w * h; q0++) {
      if (!M[q0] || L[q0]) continue;
      var id = out.length + 1, top = 0, px = [], x0 = w, y0 = h, x1 = -1, y1 = -1;
      st[top++] = q0; L[q0] = id;
      while (top) {
        var q = st[--top], x = q % w, y = (q - x) / w; px.push(q);
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
          var xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          var r = yy * w + xx; if (M[r] && !L[r]) { L[r] = id; st[top++] = r; }
        }
      }
      var e = [x0 <= 0, y0 <= 0, x1 >= w - 1, y1 >= h - 1];
      out.push({ px: px, area: px.length, x0: x0, y0: y0, x1: x1, y1: y1, edges: e[0] + e[1] + e[2] + e[3], across: (e[0] && e[2]) || (e[1] && e[3]) });
    }
    return out;
  }
  /* The largest value of a within r pixels to each side, inside the box x0..x1, y0..y1. */
  function maxNear(a, w, x0, y0, x1, y1, r) {
    var t = new Float32Array(a.length), o = new Float32Array(a.length), x, y, k, m;
    for (y = y0; y <= y1; y++) for (x = x0; x <= x1; x++) { m = 0; for (k = Math.max(x0, x - r); k <= Math.min(x1, x + r); k++) if (a[y * w + k] > m) m = a[y * w + k]; t[y * w + x] = m; }
    for (y = y0; y <= y1; y++) for (x = x0; x <= x1; x++) { m = 0; for (k = Math.max(y0, y - r); k <= Math.min(y1, y + r); k++) if (t[k * w + x] > m) m = t[k * w + x]; o[y * w + x] = m; }
    return o;
  }
  /* A piece is first cut out generously, so it holds the blurred rim of the object and often the shadow beside it. Its edge is
     then peeled back, pixel by pixel from the outside, for as long as a pixel is less than half as strong as the strongest pixel
     close by, which puts the edge in the middle of the blur.
     Strength is how far the colour is from the background. Where most of the piece is clearly another colour than the background,
     only the part of that distance counts that a shadow cannot make (a shadow darkens, it does not change the colour), so a
     shadow comes off however dark it is. An object that is itself a darker shade of the background cannot be told from its shadow
     that way: there a shadow comes off only when it is much weaker than the object. */
  function peel(p, wk, pc) {
    var w = p.w, h = p.h, In = new Uint8Array(w * h), Dm = new Float32Array(w * h), i, q, gone = 0;
    function middle(v) { v.sort(function (a, b) { return a - b; }); return v.length ? v[v.length >> 1] : 0; }
    var ds = [], os = [];
    for (i = 0; i < pc.area; i += 3) ds.push(wk.D[pc.px[i]]);
    var midD = middle(ds);
    for (i = 0; i < pc.area; i += 3) if (wk.D[pc.px[i]] >= midD) os.push(wk.off[pc.px[i]]);
    var midO = middle(os), hued = midO >= Math.max(15, 0.3 * midD), A = hued ? wk.off : wk.D, mid = hued ? midO : midD;
    for (i = 0; i < pc.area; i++) { q = pc.px[i]; In[q] = 1; Dm[q] = A[q]; }
    if (hued) for (i = 0; i < pc.area; i++) { q = pc.px[i]; if (wk.shade[q] && A[q] < 0.3 * mid) { In[q] = 0; Dm[q] = 0; gone++; } }
    var near = maxNear(Dm, w, pc.x0, pc.y0, pc.x1, pc.y1, 4), wide = hued ? near : maxNear(Dm, w, pc.x0, pc.y0, pc.x1, pc.y1, 14);
    var list = pc.px.slice(), next, mark = new Uint8Array(w * h);
    function edge(c) { var x = c % w, y = (c - x) / w; return x === 0 || y === 0 || x === w - 1 || y === h - 1 ? false : !(In[c - 1] && In[c + 1] && In[c - w] && In[c + w]); }
    for (var round = 0; round < 60 && list.length; round++) {
      next = [];
      for (i = 0; i < list.length; i++) {
        q = list[i]; if (!In[q] || mark[q] || !edge(q)) continue;
        if (A[q] < 0.5 * (wk.shade[q] ? wide[q] : near[q])) { mark[q] = 1; next.push(q); }
      }
      for (i = 0; i < next.length; i++) { In[next[i]] = 0; gone++; }
      list = [];
      for (i = 0; i < next.length; i++) { q = next[i]; list.push(q - 1, q + 1, q - w, q + w); }
    }
    /* background in shadow that the piece closes in on all sides, as seen through a hole, comes out as well */
    if (!hued) for (i = 0; i < pc.area; i++) { q = pc.px[i]; if (In[q] && wk.shade[q] && A[q] < 0.5 * mid) { In[q] = 0; gone++; } }
    if (!gone) return pc;
    var parts = pieces(tidy(In, w, h), w, h), best = null;
    parts.forEach(function (c) { if (!best || c.area > best.area) best = c; });
    return best || pc;
  }

  /* ---------- the edge of one piece ---------- */
  /* The piece on a small grid of its own with an empty rim, holes filled. */
  function solid(p, pc) {
    var w = pc.x1 - pc.x0 + 3, h = pc.y1 - pc.y0 + 3, M = new Uint8Array(w * h), i;
    for (i = 0; i < pc.area; i++) { var q = pc.px[i], x = q % p.w, y = (q - x) / p.w; M[(y - pc.y0 + 1) * w + (x - pc.x0 + 1)] = 1; }
    var out = new Uint8Array(w * h), st = new Int32Array(w * h), top = 0;
    st[top++] = 0; out[0] = 1;
    while (top) {
      var c = st[--top], cx = c % w, cy = (c - cx) / w, nb = [cx > 0 ? c - 1 : -1, cx < w - 1 ? c + 1 : -1, cy > 0 ? c - w : -1, cy < h - 1 ? c + w : -1];
      for (i = 0; i < 4; i++) { var r = nb[i]; if (r >= 0 && !M[r] && !out[r]) { out[r] = 1; st[top++] = r; } }
    }
    var holeM = new Uint8Array(w * h), filled = 0;
    for (i = 0; i < w * h; i++) if (!M[i] && !out[i]) { holeM[i] = 1; filled++; }
    var holes = [];
    if (filled) holes = pieces(holeM, w, h).filter(function (hp) { return hp.area >= Math.max(12, 0.004 * pc.area); });
    for (i = 0; i < w * h; i++) if (holeM[i]) M[i] = 1;
    return { M: M, w: w, h: h, holes: holes, area: pc.area + filled };
  }
  /* Walks once round the piece along the cracks between pixels, the piece on the right hand. Returns the corners passed, in grid units. */
  function trace(s) {
    var M = s.M, w = s.w, h = s.h, q0 = 0;
    while (q0 < w * h && !M[q0]) q0++;
    if (q0 >= w * h) return [];
    var sx = q0 % w, sy = (q0 - sx) / w, x = sx + 1, y = sy, d = 0, P = [[sx, sy], [x, y]];
    var DX = [1, 0, -1, 0], DY = [0, 1, 0, -1];
    function at(px, py) { return px >= 0 && py >= 0 && px < w && py < h && M[py * w + px] === 1; }
    var guard = 4 * w * h + 8;
    while (guard-- > 0) {
      var L, R;   // the pixels ahead to the left and to the right of the way we walk
      if (d === 0) { L = at(x, y - 1); R = at(x, y); } else if (d === 1) { L = at(x, y); R = at(x - 1, y); }
      else if (d === 2) { L = at(x - 1, y); R = at(x - 1, y - 1); } else { L = at(x - 1, y - 1); R = at(x, y - 1); }
      d = L ? (d + 3) % 4 : R ? d : (d + 1) % 4;
      x += DX[d]; y += DY[d];
      if (x === sx && y === sy) break;
      P.push([x, y]);
    }
    return P;
  }
  /* The crack walk gives stairs. The middles of its steps make a slope of them, and a short running mean takes out the rest. */
  function smooth(P) {
    var n = P.length, M = [], i;
    for (i = 0; i < n; i++) { var a = P[i], b = P[(i + 1) % n]; M.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]); }
    var O = [], W = [1, 2, 3, 2, 1];
    for (i = 0; i < n; i++) {
      var sx = 0, sy = 0;
      for (var k = -2; k <= 2; k++) { var q = M[(i + k + 2 * n) % n]; sx += W[k + 2] * q[0]; sy += W[k + 2] * q[1]; }
      O.push([sx / 9, sy / 9]);
    }
    return O;
  }

  /* ---------- lines and arcs through a contour ---------- */
  function boxOf(P) {
    var a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    for (var i = 0; i < P.length; i++) { if (P[i][0] < a) a = P[i][0]; if (P[i][0] > c) c = P[i][0]; if (P[i][1] < b) b = P[i][1]; if (P[i][1] > d) d = P[i][1]; }
    return [a, b, c, d];
  }
  function segDist(p, a, b) {
    var dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy, t = L2 > 0 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t; return hyp(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
  }
  /* The circle that fits best the points C[i0], C[i0 + 1], ... (cnt of them, round the end of the row). */
  function circleOf(C, i0, cnt) {
    var n = C.length, mx = 0, my = 0, i, p;
    for (i = 0; i < cnt; i++) { p = C[(i0 + i) % n]; mx += p[0]; my += p[1]; }
    mx /= cnt; my /= cnt;
    var suu = 0, svv = 0, suv = 0, suuu = 0, svvv = 0, suvv = 0, svuu = 0;
    for (i = 0; i < cnt; i++) { p = C[(i0 + i) % n]; var u = p[0] - mx, v = p[1] - my; suu += u * u; svv += v * v; suv += u * v; suuu += u * u * u; svvv += v * v * v; suvv += u * v * v; svuu += v * u * u; }
    var det = suu * svv - suv * suv; if (Math.abs(det) < 1e-9 * (suu + svv) * (suu + svv) || !(det !== 0)) return null;
    var e = (suuu + suvv) / 2, f = (svvv + svuu) / 2, uc = (e * svv - f * suv) / det, vc = (f * suu - e * suv) / det;
    var r = Math.sqrt(uc * uc + vc * vc + (suu + svv) / cnt), cx = mx + uc, cy = my + vc, ss = 0, worst = 0, turn = 0, prev = 0;
    for (i = 0; i < cnt; i++) {
      p = C[(i0 + i) % n]; var dv = Math.abs(hyp(p[0] - cx, p[1] - cy) - r); ss += dv * dv; if (dv > worst) worst = dv;
      var ang = Math.atan2(p[1] - cy, p[0] - cx);
      if (i) { var da = ang - prev; while (da > PI) da -= 2 * PI; while (da < -PI) da += 2 * PI; turn += da; }
      prev = ang;
    }
    return { c: [cx, cy], r: r, rms: Math.sqrt(ss / cnt), max: worst, sweep: turn };
  }
  /* The straight line that fits best the same kind of run of points: a point on it and its direction. */
  function lineOf(C, i0, cnt) {
    var n = C.length, mx = 0, my = 0, i, p, sxx = 0, syy = 0, sxy = 0;
    for (i = 0; i < cnt; i++) { p = C[(i0 + i) % n]; mx += p[0]; my += p[1]; }
    mx /= cnt; my /= cnt;
    for (i = 0; i < cnt; i++) { p = C[(i0 + i) % n]; sxx += (p[0] - mx) * (p[0] - mx); syy += (p[1] - my) * (p[1] - my); sxy += (p[0] - mx) * (p[1] - my); }
    var a = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    return { p: [mx, my], d: [Math.cos(a), Math.sin(a)] };
  }
  function cross(l1, l2) {
    var den = l1.d[0] * l2.d[1] - l1.d[1] * l2.d[0]; if (Math.abs(den) < 0.26) return null;   // closer than 15 degrees to parallel
    var t = ((l2.p[0] - l1.p[0]) * l2.d[1] - (l2.p[1] - l1.p[1]) * l2.d[0]) / den;
    return [l1.p[0] + t * l1.d[0], l1.p[1] + t * l1.d[1]];
  }
  /* Douglas-Peucker on the run of points from index a to index b (b may pass the end of the row): the indices to keep. */
  function rdpRun(C, a, b, eps, keep) {
    var n = C.length, stack = [[a, b]];
    while (stack.length) {
      var s = stack.pop(), A = C[s[0] % n], B = C[s[1] % n], worst = 0, wi = -1;
      for (var i = s[0] + 1; i < s[1]; i++) { var d = segDist(C[i % n], A, B); if (d > worst) { worst = d; wi = i; } }
      if (wi >= 0 && worst > eps) { keep.push(wi % n); stack.push([s[0], wi], [wi, s[1]]); }
    }
  }
  function turnAt(C, V, k) {
    var m = V.length, a = C[V[(k - 1 + m) % m]], b = C[V[k]], c = C[V[(k + 1) % m]];
    var t = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]);
    while (t > PI) t -= 2 * PI; while (t < -PI) t += 2 * PI; return t;
  }
  /* Where a straight line and a circle meet, on the side of the point raw; where they miss each other, half way between them. */
  function meet(L, c, raw) {
    var t = (c.c[0] - L.p[0]) * L.d[0] + (c.c[1] - L.p[1]) * L.d[1], fx = L.p[0] + t * L.d[0], fy = L.p[1] + t * L.d[1], d = hyp(fx - c.c[0], fy - c.c[1]);
    if (d >= c.r) { var k = (c.r + d) / (2 * d); return [c.c[0] + (fx - c.c[0]) * k, c.c[1] + (fy - c.c[1]) * k]; }
    var h = Math.sqrt(c.r * c.r - d * d), A = [fx + h * L.d[0], fy + h * L.d[1]], B = [fx - h * L.d[0], fy - h * L.d[1]];
    return hyp(A[0] - raw[0], A[1] - raw[1]) < hyp(B[0] - raw[0], B[1] - raw[1]) ? A : B;
  }
  /* tol: how far the outline may lie from the contour. fine: the size of one pixel of the search, which is as close as an arc can be asked to fit. */
  function fit(C, tol, fine) {
    var n = C.length, B = boxOf(C), diag = hyp(B[2] - B[0], B[3] - B[1]), eps = tol > 0 ? tol : 0.012 * diag, i, k;
    if (n < 8 || !(diag > 0)) return { pts: C.map(function (p) { return [p[0], p[1]]; }), sweep: C.map(function () { return 0; }) };
    var arcTol = Math.min(1.25 * eps, Math.max(0.5 * eps, 1.2 * (fine > 0 ? fine : eps / 3)));
    var all = circleOf(C, 0, n);
    if (all && all.rms <= 0.03 * all.r && all.max <= Math.max(0.08 * all.r, 1.5 * eps)) {
      return { pts: [[all.c[0] - all.r, all.c[1]], [all.c[0] + all.r, all.c[1]]], sweep: [PI, PI] };   // two half turns make the circle
    }
    /* corners: the point furthest from the middle, the point furthest from that one, and what Douglas-Peucker adds between them */
    var cx = 0, cy = 0; for (i = 0; i < n; i++) { cx += C[i][0]; cy += C[i][1]; } cx /= n; cy /= n;
    var i0 = 0, far = -1; for (i = 0; i < n; i++) { var d0 = hyp(C[i][0] - cx, C[i][1] - cy); if (d0 > far) { far = d0; i0 = i; } }
    var i1 = i0; far = -1; for (i = 0; i < n; i++) { var d1 = hyp(C[i][0] - C[i0][0], C[i][1] - C[i0][1]); if (d1 > far) { far = d1; i1 = i; } }
    var lo = Math.min(i0, i1), hi = Math.max(i0, i1), keep = [lo, hi];
    rdpRun(C, lo, hi, eps, keep); rdpRun(C, hi, lo + n, eps, keep);
    var V = keep.sort(function (a, b) { return a - b; }).filter(function (v, j, A) { return !j || v !== A[j - 1]; }), m = V.length;
    function cnt(a, b) { return ((V[b % m] - V[a % m] + n) % n || n) + 1; }      // points from corner a to corner b, both counted
    function good(c) { return c && c.r <= 4 * diag && c.max <= arcTol && Math.abs(c.sweep) <= 5.9; }
    function arcFrom(a, b) {
      var c = circleOf(C, V[a % m], cnt(a, b));
      if (!good(c) || Math.abs(c.sweep) < 0.6) return null;
      for (var j = a + 1; j < b; j++) { var t = turnAt(C, V, j % m); if (Math.abs(t) > 1.4 || (t * c.sweep < 0 && Math.abs(t) > 0.09)) return null; }
      return c;
    }
    /* sides: each from contour point i0 over num points, an arc or straight. The longest run of corners that one circle fits becomes an arc. */
    var S = [];
    k = 0;
    while (k < m) {
      var bestJ = -1, bestC = null;
      for (var j = k + 2; j <= m; j++) { var c = arcFrom(k, j); if (!c) break; bestJ = j; bestC = c; }
      if (bestJ > 0) { S.push({ i0: V[k], num: cnt(k, bestJ), arc: bestC }); k = bestJ; } else { S.push({ i0: V[k], num: cnt(k, k + 1), arc: null }); k++; }
    }
    function len(s) { var a = C[s.i0], b = C[(s.i0 + s.num - 1) % n]; return hyp(b[0] - a[0], b[1] - a[1]); }
    /* an arc takes in the side after it or before it for as long as one circle still fits both */
    var again = true;
    while (again && S.length > 2) {
      again = false;
      for (k = 0; k < S.length && !again; k++) {
        var s = S[k], k2 = (k + 1) % S.length, nx = S[k2];
        if (!s.arc && !nx.arc) continue;
        var both = circleOf(C, s.i0, s.num + nx.num - 1);
        if (!good(both) || both.sweep * (s.arc || nx.arc).sweep < 0) continue;
        s.num += nx.num - 1; s.arc = both; S.splice(k2, 1); again = true;
      }
    }
    /* a very short straight side between two straight ones is a worn or blurred corner: the two long sides are let meet */
    var minLen = Math.max(2.2 * eps, 0.035 * diag);
    again = true;
    while (again && S.length > 3) {
      again = false;
      for (k = 0; k < S.length && !again; k++) {
        var sh = S[k], pv = S[(k - 1 + S.length) % S.length], nxt = S[(k + 1) % S.length];
        if (sh.arc || pv.arc || nxt.arc || len(sh) >= minLen) continue;
        var half = Math.floor((sh.num - 1) / 2);
        pv.num += half; nxt.i0 = (pv.i0 + pv.num - 1) % n; nxt.num += sh.num - 1 - half; nxt.join = true;
        S.splice(k, 1); again = true;
      }
    }
    /* two straight sides in a row that one line fits as well are one side: the corner between them came from where the search began */
    function oneLine(i, num) {
      var cut = Math.floor(0.06 * num), L = lineOf(C, (i + cut) % n, num - 2 * cut), worst = 0;
      for (var j = cut; j < num - cut; j++) { var q = C[(i + j) % n], dv = Math.abs((q[0] - L.p[0]) * L.d[1] - (q[1] - L.p[1]) * L.d[0]); if (dv > worst) worst = dv; }
      return worst;
    }
    again = true;
    while (again && S.length > 3) {
      again = false;
      for (k = 0; k < S.length && !again; k++) {
        var s1 = S[k], kn = (k + 1) % S.length, s2 = S[kn];
        if (s1.arc || s2.arc || oneLine(s1.i0, s1.num + s2.num - 1) > 0.8 * eps) continue;
        s1.num += s2.num - 1; S.splice(kn, 1); again = true;
      }
    }
    /* each straight side as the best line through its own points. Two straight sides meet where their lines cross, a straight side
       and an arc where the line meets the circle. */
    var ns = S.length, lines = [], pts = [], sweep = [];
    for (k = 0; k < ns; k++) {
      var sd = S[k], cut = Math.floor(0.12 * sd.num); lines.push(null);
      if (!sd.arc && sd.num - 2 * cut >= 5) lines[k] = lineOf(C, (sd.i0 + cut) % n, sd.num - 2 * cut);
    }
    for (k = 0; k < ns; k++) {
      var cur = S[k], prv = (k - 1 + ns) % ns, raw = C[cur.i0], P = [raw[0], raw[1]], X = null, reach = Math.max(4 * eps, 0.06 * diag);
      if (lines[k] && lines[prv]) { X = cross(lines[prv], lines[k]); if (cur.join) reach = 6 * minLen; }
      else if (lines[k] && S[prv].arc) X = meet(lines[k], S[prv].arc, raw);
      else if (lines[prv] && cur.arc) X = meet(lines[prv], cur.arc, raw);
      if (X && hyp(X[0] - raw[0], X[1] - raw[1]) <= reach) P = X;
      pts.push(P);
    }
    for (k = 0; k < ns; k++) {
      var arc = S[k].arc, sw = 0;
      if (arc) {
        var a = pts[k], b = pts[(k + 1) % ns];
        sw = Math.atan2(b[1] - arc.c[1], b[0] - arc.c[0]) - Math.atan2(a[1] - arc.c[1], a[0] - arc.c[0]);
        while (sw - arc.sweep > PI) sw -= 2 * PI; while (sw - arc.sweep < -PI) sw += 2 * PI;
        if (Math.abs(sw) < 0.05) sw = 0;
      }
      sweep.push(sw);
    }
    return { pts: pts, sweep: sweep };
  }

  /* ---------- an outline as points ---------- */
  /* The arc from a to b that turns through sw: its centre and radius. */
  function arcOf(a, b, sw) {
    var dx = b[0] - a[0], dy = b[1] - a[1], c = hyp(dx, dy);
    if (!(c > 0) || Math.abs(sw) < 1e-3) return null;
    var h = (c / 2) / Math.tan(sw / 2), cx = (a[0] + b[0]) / 2 - dy / c * h, cy = (a[1] + b[1]) / 2 + dx / c * h;
    return { c: [cx, cy], r: hyp(a[0] - cx, a[1] - cy), a0: Math.atan2(a[1] - cy, a[0] - cx) };
  }
  function sample(o, perTurn) {
    var n = o.pts.length, out = [], N = perTurn || 64;
    for (var k = 0; k < n; k++) {
      var a = o.pts[k], b = o.pts[(k + 1) % n], sw = o.sweep[k], arc = sw ? arcOf(a, b, sw) : null;
      out.push([a[0], a[1]]);
      if (!arc) continue;
      var steps = Math.max(2, Math.ceil(Math.abs(sw) / (2 * PI / N)));
      for (var i = 1; i < steps; i++) { var t = arc.a0 + sw * i / steps; out.push([arc.c[0] + arc.r * Math.cos(t), arc.c[1] + arc.r * Math.sin(t)]); }
    }
    return out;
  }
  /* How far the traced contour lies from the fitted outline: root mean square and the worst point. */
  function misfit(C, o) {
    var P = sample(o, 96), n = P.length, ss = 0, worst = 0;
    for (var i = 0; i < C.length; i++) {
      var best = Infinity;
      for (var k = 0; k < n; k++) { var d = segDist(C[i], P[k], P[(k + 1) % n]); if (d < best) best = d; }
      ss += best * best; if (best > worst) worst = best;
    }
    return { rms: Math.sqrt(ss / Math.max(1, C.length)), max: worst };
  }
  function square(o) {
    var n = o.pts.length, P = o.pts.map(function (p) { return [p[0], p[1]]; }), k, sx = 0, sy = 0, cx = 0, cy = 0;
    for (k = 0; k < n; k++) {
      cx += P[k][0] / n; cy += P[k][1] / n;
      if (o.sweep[k]) continue;
      var b = P[(k + 1) % n], L = hyp(b[0] - P[k][0], b[1] - P[k][1]), a4 = 4 * Math.atan2(b[1] - P[k][1], b[0] - P[k][0]);
      sx += L * Math.cos(a4); sy += L * Math.sin(a4);
    }
    var rot = Math.atan2(sy, sx) / 4, by = 0;   // the way most straight sides lean from level or plumb, between -45 and 45 degrees
    if (Math.abs(rot) <= 0.26 && (sx || sy)) {
      by = -rot;
      var c = Math.cos(-rot), s = Math.sin(-rot);
      P = P.map(function (p) { var x = p[0] - cx, y = p[1] - cy; return [cx + c * x - s * y, cy + s * x + c * y]; });
    }
    for (var pass = 0; pass < 3; pass++) for (k = 0; k < n; k++) {
      if (o.sweep[k]) continue;
      var A = P[k], B = P[(k + 1) % n], dx = B[0] - A[0], dy = B[1] - A[1];
      if (Math.abs(dy) <= 0.105 * Math.abs(dx)) { var my = (A[1] + B[1]) / 2; A[1] = my; B[1] = my; }
      else if (Math.abs(dx) <= 0.105 * Math.abs(dy)) { var mx = (A[0] + B[0]) / 2; A[0] = mx; B[0] = mx; }
    }
    var out = { pts: P, sweep: o.sweep.slice() };
    Object.defineProperty(out, 'turn', { value: { by: by, about: [cx, cy] }, enumerable: false });   // how it was turned, so that what lies in it can be turned along
    return out;
  }
  /* an outline turned by an angle about a point */
  function turn(o, by, c) { var a = Math.cos(by), b = Math.sin(by); return { pts: o.pts.map(function (p) { var x = p[0] - c[0], y = p[1] - c[1]; return [c[0] + a * x - b * y, c[1] + b * x + a * y]; }), sweep: o.sweep.slice() }; }
  function toMetres(o, k) {
    var B = boxOf(sample(o, 64));
    return { version: VERSION, unit: 'm', pts: o.pts.map(function (p) { return [(p[0] - B[0]) * k, (B[3] - p[1]) * k]; }), sweep: o.sweep.map(function (s) { return -s; }) };
  }

  /* ---------- the whole search ---------- */
  /* The rim of a hole, set anew. What shows through a hole mostly lies in the shadow of the object, so half the way from the background to the
     object is not the middle of that edge. Here it is half the way from the colour in the hole to the colour of the object round it.
     hp: the hole as a piece on the grid s of the object pc; returned as such a piece again. */
  function rim(p, pc, s, hp) {
    var w = s.w, h = s.h, H = new Uint8Array(w * h), i, c; for (i = 0; i < hp.area; i++) H[hp.px[i]] = 1;
    function wide(M, n) { for (var k = 0; k < n; k++) M = swell(M, w, h, 1); return M; }
    function colour(on) {   // the middle value of each colour
      var V = [[], [], []]; for (i = 0; i < w * h; i++) if (on(i)) { var q = at(i); if (q >= 0) for (c = 0; c < 3; c++) V[c].push(p.ch[c][q]); }
      return V[0].length < 4 ? null : V.map(function (v) { v.sort(function (a, b) { return a - b; }); return v[v.length >> 1]; });
    }
    function at(i) { var x = i % w + pc.x0 - 1, y = Math.floor(i / w) + pc.y0 - 1; return x < 0 || y < 0 || x >= p.w || y >= p.h ? -1 : y * p.w + x; }
    var In = swell(swell(H, w, h, 0), w, h, 0), near = wide(H, 2), W3 = wide(near, 1), W5 = wide(W3, 2), a = colour(function (i) { return In[i]; }), b = colour(function (i) { return W5[i] && !W3[i] && s.M[i]; });
    if (!a || !b) return hp;
    var d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = d[0] * d[0] + d[1] * d[1] + d[2] * d[2]; if (L < 400) return hp;   // too much alike to tell the two apart
    for (i = 0; i < w * h; i++) if (near[i]) { var q = at(i); if (q >= 0) H[i] = (p.ch[0][q] - a[0]) * d[0] + (p.ch[1][q] - a[1]) * d[1] + (p.ch[2][q] - a[2]) * d[2] < 0.5 * L ? 1 : 0; }
    var best = null; pieces(tidy(H, w, h), w, h).forEach(function (q) { if (!best || q.area > best.area) best = q; });
    return best && best.area > 0.5 * hp.area && best.area < 2.5 * hp.area && best.edges === 0 ? best : hp;
  }
  function describe(p, pc, id) {
    var s = solid(p, pc), raw = trace(s), rings = []; if (raw.length < 8) return null;
    var f = p.f, C = smooth(raw).map(function (q) { return [(q[0] + pc.x0 - 1) * f, (q[1] + pc.y0 - 1) * f]; });
    var B = boxOf(C), tol = Math.max(1.6 * f, 0.012 * hyp(B[2] - B[0], B[3] - B[1])), o = fit(C, tol, f);
    var d = { id: id, area: s.area * f * f, box: B, cut: pc.edges > 0, holes: s.holes.length, tol: tol, contour: C, outline: o, err: misfit(C, o).rms };
    /* each hole is traced and fitted in the same way, on the small grid of the piece */
    s.holes.forEach(function (hp) {
      hp = rim(p, pc, s, hp); var hr = trace(solid(s, hp)); if (hr.length < 8) return;
      var hc = smooth(hr).map(function (q) { return [(q[0] + hp.x0 + pc.x0 - 2) * f, (q[1] + hp.y0 + pc.y0 - 2) * f]; }), hb = boxOf(hc);
      rings.push(fit(hc, Math.max(1.6 * f, 0.012 * hyp(hb[2] - hb[0], hb[3] - hb[1])), f));
    });
    Object.defineProperty(d, 'rings', { value: rings, enumerable: false });
    Object.defineProperty(d, 'px', { value: pc.px, enumerable: false, writable: true });
    return d;
  }
  function scan(img) {
    var p = shrink(img, SIDE), bg = background(p), n = p.w * p.h, out = { version: VERSION, unit: 'px', width: img.width, height: img.height, objects: [] };
    Object.defineProperty(out, 'work', { value: { p: p, bg: bg, D: null, off: null, shade: null, floor: 0 }, enumerable: false });
    if (!bg.co || p.w < 16 || p.h < 16) return out;
    var D = new Float32Array(n), off = new Float32Array(n), shade = new Uint8Array(n), top = 0, i;
    for (i = 0; i < n; i++) { var jd = judge(p, bg, i); D[i] = jd.d; off[i] = jd.off; shade[i] = jd.shade ? 1 : 0; if (D[i] > top) top = D[i]; }
    var floor = bg.cl ? Math.max(12, 1.4 * bg.most) : Math.max(12, 6 * bg.noise);   // nearer than this to the background is background
    out.work.D = D; out.work.off = off; out.work.shade = shade; out.work.floor = floor;
    if (top < 2 * floor) return out;
    var M = new Uint8Array(n); for (i = 0; i < n; i++) M[i] = D[i] > floor ? 1 : 0;
    var minArea = Math.max(40, 0.003 * n);
    var list = pieces(tidy(M, p.w, p.h), p.w, p.h).filter(function (pc) { return pc.area >= minArea && pc.edges < 3 && !pc.across; })   // what runs right across the picture is the table, not an object
      .map(function (pc) { return peel(p, out.work, pc); }).filter(function (pc) { return pc.area >= minArea; });
    list.sort(function (a, b) { return (a.edges ? 1 : 0) - (b.edges ? 1 : 0) || b.area - a.area; });   // whole objects first, the largest first
    list.slice(0, MAXOBJ).forEach(function (pc) { var o = describe(p, pc, out.objects.length + 1); if (o) out.objects.push(o); });
    return out;
  }
  function inside(P, x, y) {
    var c = false;
    for (var i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > y) !== (P[j][1] > y) && x < (P[j][0] - P[i][0]) * (y - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c;
    return c;
  }
  /* The object under a point of the picture; where the search found none there, the part that looks like that spot. */
  function at(sc, x, y) {
    var hit = null;
    sc.objects.forEach(function (o) { if (inside(o.contour, x, y) && (!hit || o.area < hit.area)) hit = o; });
    return hit || grow(sc, x, y) || part(sc, x, y);
  }

  /* ---------- from a touched spot, by the edges around it ---------- */
  /* How sharply the picture changes at each pixel: the steepest of the three colours. Kept with the scan. */
  function steep(wk) {
    if (wk.G) return wk.G;
    var p = wk.p, w = p.w, h = p.h, G = new Float32Array(w * h), x, y, c;
    for (y = 1; y < h - 1; y++) for (x = 1; x < w - 1; x++) {
      var i = y * w + x, best = 0;
      for (c = 0; c < 3; c++) {
        var A = p.ch[c], gx = (A[i + 1 - w] + 2 * A[i + 1] + A[i + 1 + w] - A[i - 1 - w] - 2 * A[i - 1] - A[i - 1 + w]) / 4,
          gy = (A[i + w - 1] + 2 * A[i + w] + A[i + w + 1] - A[i - w - 1] - 2 * A[i - w] - A[i - w + 1]) / 4, g = hyp(gx, gy);
        if (g > best) best = g;
      }
      G[i] = best;
    }
    for (x = 0; x < w; x++) { G[x] = G[w + x]; G[(h - 1) * w + x] = G[(h - 2) * w + x]; }       // the rim takes its neighbour's value,
    for (y = 0; y < h; y++) { G[y * w] = G[y * w + 1]; G[y * w + w - 1] = G[y * w + w - 2]; }   // or the search would run round the frame
    wk.G = G; return G;
  }
  /* Lightness and two colour ratios that shading leaves nearly alone. */
  function tint(p, i) {
    var r = p.ch[0][i], g = p.ch[1][i], b = p.ch[2][i], S = r + g + b + 30;
    return [(r + g + b) / 3, 255 * (r - g) / S, 255 * (r + g - 2 * b) / S];
  }
  var LEVELS = 256;   // the search rises in half steps of grey, up to 128

  /* The search from one spot. It spreads over the picture, always taking next the pixel that is easiest to reach, where a pixel is hard
     to reach when the picture changes sharply there (an edge) or when its colour is far from the spot's. So it fills the surface under
     the spot first, however it is shaded, and breaks out over the edge late and all at once. Returns the order in which pixels were
     reached, how many were reached by each level, which sides of the picture were touched by then, and the levels that stand just
     before such a break, the likeliest first. */
  function spread(wk, q0, like) {
    var p = wk.p, w = p.w, h = p.h, n = w * h, G = steep(wk), i, c, dx, dy, m = [0, 0, 0], k = 0;
    for (dy = -2; dy <= 2; dy++) for (dx = -2; dx <= 2; dx++) {
      var x = q0 % w + dx, y = Math.floor(q0 / w) + dy; if (x < 0 || y < 0 || x >= w || y >= h) continue;
      var t0 = tint(p, y * w + x); for (c = 0; c < 3; c++) m[c] += t0[c]; k++;
    }
    for (c = 0; c < 3; c++) m[c] /= k;
    var wL = Math.max(0.3, Math.min(1, 1 - hyp(m[1], m[2]) / 80));   // a strong colour is known by its colour, a grey by its lightness
    var cost = new Uint8Array(n);
    for (i = 0; i < n; i++) {
      var t = tint(p, i), d;
      if (like) d = t[0] < like.lo[0] || t[0] > like.hi[0] || t[1] < like.lo[1] || t[1] > like.hi[1] || t[2] < like.lo[2] || t[2] > like.hi[2] ? LEVELS : Math.min(G[i], LEVELS / 2 - 3);
      else d = Math.max(G[i], 0.25 * hyp(wL * (t[0] - m[0]), t[1] - m[1], t[2] - m[2]));
      cost[i] = Math.min(LEVELS - 1, Math.round(2 * d));
    }
    var lev = new Int16Array(n).fill(-1), ord = new Int32Array(n), cnt = new Int32Array(LEVELS), side = new Uint8Array(LEVELS), done = 0, seen = 0;
    var B = [], L; for (L = 0; L < LEVELS; L++) B.push([]);
    B[0].push(q0);
    for (L = 0; L < LEVELS; L++) {
      var b = B[L];
      while (b.length) {
        var q = b.pop(); if (lev[q] >= 0) continue;
        lev[q] = L; ord[done++] = q;
        var qx = q % w, qy = (q - qx) / w;
        if (qx === 0) seen |= 1; if (qy === 0) seen |= 2; if (qx === w - 1) seen |= 4; if (qy === h - 1) seen |= 8;
        var nb = [qx > 0 ? q - 1 : -1, qx < w - 1 ? q + 1 : -1, qy > 0 ? q - w : -1, qy < h - 1 ? q + w : -1];
        for (i = 0; i < 4; i++) { var r = nb[i]; if (r >= 0 && lev[r] < 0) B[Math.max(L, cost[r])].push(r); }
      }
      cnt[L] = done; side[L] = seen;
    }
    var least = Math.max(40, 0.0008 * n), most = 0.7 * n, list = [], end = like ? LEVELS - 3 : LEVELS - 1;
    function sides(v) { return (v & 1) + ((v >> 1) & 1) + ((v >> 2) & 1) + ((v >> 3) & 1); }
    for (L = 1; L < end; L++) {   // without given colours the top level counts too: the edge of black on white is as steep as an edge gets
      var A = cnt[L]; if (A < least || A > most || sides(side[L]) >= 3 || cnt[L + 1] === A) continue;
      var ahead = Math.log(cnt[Math.min(LEVELS - 1, L + 2)] / A), behind = Math.log(A / Math.max(1, cnt[Math.max(0, L - 3)]));
      var score = ahead - behind - 0.6 * sides(side[L]);
      if (ahead < 0.14 || score < 0.2) continue;   // a break counts when the piece was at rest before it: bare ground never is
      list.push({ level: L, score: score });
    }
    /* In a search that keeps to given colours, all that can be reached without leaving them is a find of its own: it has no break
       after it, because the colours end there. */
    if (like) {
      L = LEVELS - 2; A = cnt[L];
      var whole = Math.min(2, Math.log(n / A)) - Math.log(A / Math.max(1, cnt[L - 6])) - 0.6 * sides(side[L]);
      if (A >= least && A <= most && sides(side[L]) < 3 && whole >= 0.2) list.push({ level: L, score: whole });
    }
    /* of levels that lie close together only the best stands */
    list = list.filter(function (a) { return !list.some(function (o) { return o !== a && Math.abs(o.level - a.level) <= 3 && (o.score > a.score || (o.score === a.score && o.level > a.level)); }); });
    return { ord: ord, cnt: cnt, lev: lev, cost: cost, m: m, wL: wL, list: list, q0: q0 };
  }
  /* The piece reached by a level, carried on up each edge to its crest, so that the outline lies on the edge and not short of it. */
  function reach(wk, sp, level) {
    var p = wk.p, w = p.w, h = p.h, n = w * h, G = wk.G, In = new Uint8Array(n), i, front = [], round;
    for (i = 0; i < sp.cnt[level]; i++) In[sp.ord[i]] = 1;
    for (i = 0; i < sp.cnt[level]; i++) front.push(sp.ord[i]);
    for (round = 0; round < 3; round++) {
      var next = [];
      for (i = 0; i < front.length; i++) {
        var q = front[i], x = q % w, y = (q - x) / w, nb = [x > 0 ? q - 1 : -1, x < w - 1 ? q + 1 : -1, y > 0 ? q - w : -1, y < h - 1 ? q + w : -1];
        for (var k = 0; k < 4; k++) { var r = nb[k]; if (r >= 0 && !In[r] && G[r] >= G[q] && G[r] > 0.5 * level / 2) { In[r] = 1; next.push(r); } }
      }
      front = next;
    }
    var T0 = tidy(In, w, h), T = trim(T0, w, h, 2), n0 = 0, n1 = 0;
    for (i = 0; i < n; i++) { n0 += T0[i]; n1 += T[i]; }
    if (!T[sp.q0] || n1 < 0.85 * n0) T = T0;   // a thin object is all tail: it is left whole
    T[sp.q0] = 1;
    var mine = null; pieces(T, w, h).forEach(function (pc) { if (!mine && pc.px.indexOf(sp.q0) >= 0) mine = pc; });
    return mine;
  }
  /* One pixel wider (on = 1) or narrower (on = 0). */
  function swell(S, w, h, on) {
    var O = new Uint8Array(S);
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var q = y * w + x; if (S[q] === on) continue;
      if ((x > 0 && S[q - 1] === on) || (x < w - 1 && S[q + 1] === on) || (y > 0 && S[q - w] === on) || (y < h - 1 && S[q + w] === on)) O[q] = on;
    }
    return O;
  }
  /* Takes thin tails off a mask: what is left when it is made r pixels narrower, grown back a little further and cut to the mask. Corners keep their shape. */
  function trim(M, w, h, r) {
    var C = M, i; for (i = 0; i < r; i++) C = swell(C, w, h, 0); for (i = 0; i < r + 2; i++) C = swell(C, w, h, 1);
    for (i = 0; i < w * h; i++) if (!M[i]) C[i] = 0;
    return C;
  }
  /* The colours of the piece that a first search found, as a range for the lightness and for each colour ratio. The range is the
     middle four fifths of the values and as much again to each side (twice that for lightness, which shading spreads), so a part that
     leaked in does not widen it. */
  function colours(p, sp, level) {
    var n = sp.cnt[level], step = Math.max(1, Math.floor(n / 4000)), V = [[], [], []], c, i, lo = [], hi = [];
    for (i = 0; i < n; i += step) { var t = tint(p, sp.ord[i]); V[0].push(t[0]); V[1].push(t[1]); V[2].push(t[2]); }
    for (c = 0; c < 3; c++) {
      V[c].sort(function (x, y) { return x - y; });
      var a = V[c][Math.floor(0.1 * (V[c].length - 1))], b = V[c][Math.floor(0.9 * (V[c].length - 1))], more = (c ? 0.5 : 1) * (b - a) + (c ? 4 : 10);
      lo[c] = a - more; hi[c] = b + more;
    }
    return { lo: lo, hi: hi };
  }
  /* The same kind of search from the frame of the picture inward, led by edges alone. It tells for each pixel how strong an edge must
     be crossed to reach it from outside. What lies behind one closed edge is one object, whatever is printed on it. */
  function outer(wk) {
    if (wk.out) return wk.out;
    var p = wk.p, w = p.w, h = p.h, n = w * h, G = steep(wk), cost = new Uint8Array(n), lev = new Int16Array(n).fill(-1), B = [], L, i, x, y;
    for (i = 0; i < n; i++) cost[i] = Math.min(LEVELS - 1, Math.round(2 * G[i]));
    for (L = 0; L < LEVELS; L++) B.push([]);
    for (x = 0; x < w; x++) { B[cost[x]].push(x); i = (h - 1) * w + x; B[cost[i]].push(i); }
    for (y = 0; y < h; y++) { i = y * w; B[cost[i]].push(i); i += w - 1; B[cost[i]].push(i); }
    for (L = 0; L < LEVELS; L++) {
      var b = B[L];
      while (b.length) {
        var q = b.pop(); if (lev[q] >= 0) continue;
        lev[q] = L;
        var qx = q % w, qy = (q - qx) / w, nb = [qx > 0 ? q - 1 : -1, qx < w - 1 ? q + 1 : -1, qy > 0 ? q - w : -1, qy < h - 1 ? q + w : -1];
        for (i = 0; i < 4; i++) { var r = nb[i]; if (r >= 0 && lev[r] < 0) B[Math.max(L, cost[r])].push(r); }
      }
    }
    wk.out = lev; return lev;
  }
  /* What the search from outside has not reached by a level, as far as it hangs together with the spot. Thin ridges, which are the
     edges of other things, are cut through first. Returns the mask, its size and whether it lies clear of the frame. */
  function behind(wk, seeds, L) {
    var p = wk.p, w = p.w, h = p.h, n = w * h, lev = wk.out, M = new Uint8Array(n), i, R = 2;
    for (i = 0; i < n; i++) if (lev[i] > L) M[i] = 1;
    var E = M; for (i = 0; i < R; i++) E = swell(E, w, h, 0);
    var S = new Uint8Array(n), st = [], a = 0, clear = true;
    for (i = 0; i < seeds.length; i++) if (E[seeds[i]] && !S[seeds[i]]) { S[seeds[i]] = 1; st.push(seeds[i]); }
    if (!st.length) return null;
    while (st.length) {
      var q = st.pop(), qx = q % w, nb = [qx > 0 ? q - 1 : -1, qx < w - 1 ? q + 1 : -1, q - w, q + w];
      for (i = 0; i < 4; i++) { var r = nb[i]; if (r >= 0 && r < n && E[r] && !S[r]) { S[r] = 1; st.push(r); } }
    }
    for (i = 0; i < R - 1; i++) S = swell(S, w, h, 1);   // one short of all the way back: the edge itself, a pixel wide, is not reached from outside either
    for (i = 0; i < n; i++) {
      if (!S[i] || !M[i]) { S[i] = 0; continue; }
      a++; var x = i % w; if (x === 0 || x === w - 1 || i < w || i >= n - w) clear = false;
    }
    return { S: S, a: a, clear: clear };
  }
  /* The whole object round a spot, as the search from outside sees it: the piece that stays the same over a long run of levels,
     which means that one closed edge stands all the way round it. Null where there is no such piece, as in a cluttered picture,
     or where it reaches the frame. */
  function enclosed(wk, q0) {
    var p = wk.p, w = p.w, h = p.h, n = w * h, lev = outer(wk), x0 = q0 % w, y0 = (q0 - x0) / w, top = 0, dx, dy, seeds = [], L, i;
    for (dy = -2; dy <= 2; dy++) for (dx = -2; dx <= 2; dx++) {
      var x = x0 + dx, y = y0 + dy; if (x < 0 || y < 0 || x >= w || y >= h) continue;
      seeds.push(y * w + x); if (lev[y * w + x] > top) top = lev[y * w + x];
    }
    var least = Math.max(40, 0.002 * n), most = 0.6 * n, runs = [];
    for (L = 4; L < top; L += Math.max(2, L >> 3)) {   // wider steps higher up: some thirty looks at most
      var b = behind(wk, seeds, L); if (!b || b.a < least) break;
      runs.push({ L: L, a: b.a, ok: b.clear && b.a <= most });
    }
    var best = null;
    for (i = 0; i < runs.length; i++) {
      if (!runs[i].ok) continue;
      var j = i; while (j + 1 < runs.length && runs[j + 1].ok && runs[i].a <= 1.1 * runs[j + 1].a) j++;
      var len = runs[j].L / runs[i].L;
      if (runs[j].L - runs[i].L >= 8 && len >= 1.5 && (!best || len > best.len)) best = { len: len, L: runs[j].L };
    }
    if (!best) return null;
    var T = tidy(behind(wk, seeds, best.L).S, w, h), mine = null;
    var all = pieces(T, w, h);
    all.forEach(function (pc) { if (!mine && pc.px.indexOf(q0) >= 0) mine = pc; });
    all.forEach(function (pc) { if (!mine && seeds.some(function (q) { return pc.px.indexOf(q) >= 0; })) mine = pc; });
    return mine;
  }
  /* The break to take: the one that stands out most, and of breaks that stand out nearly as much the furthest out. */
  function likeliest(sp) {
    var best = 0; sp.list.forEach(function (c, i) { if (c.score > sp.list[best].score) best = i; });
    var top = sp.list[best].score; sp.list.forEach(function (c, i) { if (c.score >= top - 0.25 && c.level > sp.list[best].level) best = i; });
    return best;
  }
  /* The finds at one spot, from the narrowest to the widest: the breaks of the search from the spot, and last the whole object as the
     search from outside sees it, where there is one. */
  function grown(sc, g, k) {
    var inner = g.sp ? g.sp.list.length : 0, mine = k < inner ? reach(sc.work, g.sp, g.sp.list[k].level) : g.whole; if (!mine) return null;
    var o = describe(sc.work.p, mine, sc.objects.length + 1); if (!o) return null;
    o.picked = true;
    Object.defineProperty(o, 'grown', { value: { sp: g.sp, whole: g.whole, k: k, n: inner + (g.whole ? 1 : 0) }, enumerable: false });
    return o;
  }
  /* The object under a spot of a busy picture. Where one closed edge runs all the way round the spot, that is the object, whatever
     its colours. Otherwise it is the evenly coloured piece under the spot, as far as the edges round it. Null where neither is found. */
  function grow(sc, x, y) {
    var wk = sc.work; if (!wk || !wk.p || wk.p.w < 16 || wk.p.h < 16) return null;
    var p = wk.p, gx = Math.floor(x / p.f), gy = Math.floor(y / p.f); if (gx < 1 || gy < 1 || gx >= p.w - 1 || gy >= p.h - 1) return null;
    var q0 = gy * p.w + gx, sp = spread(wk, q0), whole = enclosed(wk, q0), inner = null, k = 0, o = null;
    if (sp.list.length) {
      inner = sp; k = likeliest(sp);
      /* a second search keeps to the colours of what the first one found, which shuts out a neighbour that the first leaked into */
      var again = spread(wk, q0, colours(p, sp, sp.list[k].level));
      if (again.list.length) {
        var k2 = likeliest(again), a1 = sp.cnt[sp.list[k].level], a2 = again.cnt[again.list[k2].level];
        /* where the first search stood out clearly and the second took in much more, the second may have run into a neighbour of
           like colour. It has, when most of what it added lies behind an edge well above the one that stopped the first. Behind weak
           edges lies more of the same surface: the far half of a lid behind its straw. */
        var over = sp.list[k].score >= 1 && a2 > 1.4 * a1;
        if (over) { var half = a1 + (a2 - a1) / 2, Lh = 0; while (Lh < LEVELS - 1 && again.cnt[Lh] < half) Lh++; over = Lh > Math.min(2 * sp.list[k].level, sp.list[k].level + 40); }
        if (!over && reach(wk, again, again.list[k2].level)) { inner = again; k = k2; }
      }
    }
    var g = { sp: inner, whole: whole };
    if (whole) o = grown(sc, g, inner ? inner.list.length : 0);
    if (!o && inner) o = grown(sc, g, k);
    if (o) sc.objects.push(o);
    return o;
  }
  /* What lies round a spot inside the outline o, as an outline of its own: a hole in an object that was found whole. Null where no closed edge
     or even colour stands round the spot, or where it runs out of the outline or takes up most of it. The list of objects stays as it was. */
  function hole(sc, o, x, y) {
    var S = sample(o, 96), B = boxOf(S), n = sc.objects.length, ob = inside(S, x, y) ? grow(sc, x, y) : null;
    if (sc.objects.length > n) sc.objects.splice(n);
    function fits(q) { return q.area <= 0.4 * (B[2] - B[0]) * (B[3] - B[1]) && q.contour.every(function (c) { return inside(S, c[0], c[1]); }); }
    while (ob && !fits(ob)) ob = ob.grown && ob.grown.k > 0 ? grown(sc, ob.grown, ob.grown.k - 1) : null;   // the first find may be the whole object: on to the narrower ones
    return ob ? ob.outline : null;
  }
  /* The next wider find at the spot (dir > 0) or the next narrower one (dir < 0): for a find that stopped short or ran too far.
     Returns the new object, which takes the place of the old one in the list, or null where there is none. */
  function wider(sc, o, dir) {
    if (!o || !o.grown) return null;
    var k = o.grown.k + (dir > 0 ? 1 : -1); if (k < 0 || k >= o.grown.n) return null;
    var nw = grown(sc, o.grown, k); if (!nw) return null;
    var at = sc.objects.indexOf(o); nw.id = o.id; if (at >= 0) sc.objects[at] = nw; else sc.objects.push(nw);
    return nw;
  }
  /* The gap between two finds that face each other a short way apart, one above the other or side by side: for each line of the
     picture that crosses both, the pixels between them. Null where they lie further apart than a tenth of the picture, or face each
     other along less than half of the shorter one. */
  function bridge(A, B, w, h) {
    var far = Math.round(0.1 * Math.max(w, h)), best = null, turn, i, u;
    for (turn = 0; turn < 2; turn++) {
      var len = turn ? h : w, lo = [new Int32Array(len).fill(1e9), new Int32Array(len).fill(1e9)], hi = [new Int32Array(len).fill(-1), new Int32Array(len).fill(-1)];
      [A, B].forEach(function (px0, s) {
        for (i = 0; i < px0.length; i++) { var q = px0[i], x = q % w, y = (q - x) / w, c = turn ? y : x, v = turn ? x : y; if (v < lo[s][c]) lo[s][c] = v; if (v > hi[s][c]) hi[s][c] = v; }
      });
      var px = [], na = 0, nb = 0, both = 0;
      for (u = 0; u < len; u++) {
        if (hi[0][u] >= 0) na++; if (hi[1][u] >= 0) nb++; if (hi[0][u] < 0 || hi[1][u] < 0) continue;
        var from = hi[0][u] < lo[1][u] ? hi[0][u] + 1 : hi[1][u] < lo[0][u] ? hi[1][u] + 1 : -1, to = hi[0][u] < lo[1][u] ? lo[1][u] - 1 : lo[0][u] - 1;
        if (from < 0) { both++; continue; }   // they overlap along this line
        if (to - from + 1 > far) continue;
        both++; for (i = from; i <= to; i++) px.push(turn ? u * w + i : i * w + u);
      }
      if (px.length && both >= 0.5 * Math.min(na, nb)) best = best ? best.concat(px) : px;   // up and down, and side to side: a part in a corner is filled both ways
    }
    return best;
  }
  /* Whether two sets of pixels lie against each other, within three pixels. */
  function against(A, B, w, h) {
    var M = new Uint8Array(w * h), i, dx, dy;
    for (i = 0; i < A.length; i++) M[A[i]] = 1;
    for (i = 0; i < B.length; i++) {
      var x = B[i] % w, y = (B[i] - x) / w;
      for (dy = -3; dy <= 3; dy++) for (dx = -3; dx <= 3; dx++) { var u = x + dx, v = y + dy; if (u >= 0 && v >= 0 && u < w && v < h && M[v * w + u]) return true; }
    }
    return false;
  }
  /* Two finds as one object: a body and its lid, say. They must touch, or face each other across a small gap, which is then filled
     straight across. A part added later against one side of such a gap widens the fill to match: the other half of the lid. The new
     object takes the place of the first. */
  function join(sc, a, b) {
    var wk = sc.work; if (!wk || !a || !b || !a.px || !b.px) return null;
    var p = wk.p, w = p.w, h = p.h, n = w * h, M = new Uint8Array(n), i, R = 2, q0 = a.px[0], mine, fresh = false;
    var gaps = (a.gaps || []).concat(b.gaps || []).map(function (g) { return { a: g.a, b: g.b, fill: g.fill }; });
    function both(A, B) { var seen = new Uint8Array(n), out = A.slice(), k; for (k = 0; k < A.length; k++) seen[A[k]] = 1; for (k = 0; k < B.length; k++) if (!seen[B[k]]) { seen[B[k]] = 1; out.push(B[k]); } return out; }
    for (i = 0; i < a.px.length; i++) M[a.px[i]] = 1;
    for (i = 0; i < b.px.length; i++) M[b.px[i]] = 1;
    function whole() {
      var C = M, found = null; for (i = 0; i < R; i++) C = swell(C, w, h, 1); for (i = 0; i < R; i++) C = swell(C, w, h, 0);
      for (i = 0; i < n; i++) if (M[i]) C[i] = 1;
      pieces(C, w, h).forEach(function (pc) { if (!found && pc.px.indexOf(q0) >= 0) found = pc; });
      return found && found.px.indexOf(b.px[0]) >= 0 ? found : null;
    }
    mine = whole();
    if (mine) {
      (a.gaps || []).forEach(function (g, gi) {
        var onA = against(g.a, b.px, w, h), onB = against(g.b, b.px, w, h); if (onA === onB || !against(g.fill, b.px, w, h)) return;   // beside the gap itself, not somewhere else along that part
        var side = onA ? 'a' : 'b', wide = { a: g.a, b: g.b }; wide[side] = both(g[side], b.px);
        var more = bridge(wide.a, wide.b, w, h), added = []; if (!more) return;
        for (i = 0; i < more.length; i++) if (!M[more[i]]) { M[more[i]] = 1; added.push(more[i]); }
        if (!added.length) return;
        gaps[gi] = { a: wide.a, b: wide.b, fill: g.fill.concat(added) };
        fresh = true;
      });
      if (fresh) mine = whole();
    } else {
      var gap = bridge(a.px, b.px, w, h); if (!gap) return null;   // they lie apart
      for (i = 0; i < gap.length; i++) M[gap[i]] = 1;
      mine = whole(); fresh = true;
      gaps.push({ a: a.px, b: b.px, fill: gap });
    }
    if (!mine) return null;
    var o = describe(p, mine, a.id); if (!o) return null;
    o.picked = true;
    Object.defineProperty(o, 'gaps', { value: gaps, enumerable: false });
    if (fresh) Object.defineProperty(o, 'bridged', { value: true, enumerable: false });
    var at = sc.objects.indexOf(a); if (at >= 0) sc.objects[at] = o; else sc.objects.push(o);
    at = sc.objects.indexOf(b); if (at >= 0) sc.objects.splice(at, 1);
    return o;
  }
  /* ---------- from a rough cut-out ---------- */
  /* The mean of a over the square of r pixels to each side of every pixel, less where the square runs out of the picture. */
  function mean(a, w, h, r) {
    var S = new Float64Array((w + 1) * (h + 1)), o = new Float32Array(w * h), x, y, W = w + 1;
    for (y = 0; y < h; y++) { var row = 0; for (x = 0; x < w; x++) { row += a[y * w + x]; S[(y + 1) * W + x + 1] = S[y * W + x + 1] + row; } }
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      var x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
      o[y * w + x] = (S[y1 * W + x1] - S[y0 * W + x1] - S[y1 * W + x0] + S[y0 * W + x0]) / ((x1 - x0) * (y1 - y0));
    }
    return o;
  }
  /* A soft mask laid onto the edges of the photo (a guided filter). Round each pixel the mask is written as a sum of the three colours, as well
     as that can be done in a small square: where object and ground differ in colour, the step of the mask moves to the step of the colour, and
     where they do not, the mask stays as it was, only softer. eps is the change of colour that still counts as the same surface. */
  function onEdges(p, a, r, eps) {
    var w = p.w, h = p.h, n = w * h, i, c, d, I = p.ch, m = [], ma = mean(a, w, h, r), t = new Float32Array(n), C = {}, ca = [], A = [new Float32Array(n), new Float32Array(n), new Float32Array(n)], B = new Float32Array(n);
    for (c = 0; c < 3; c++) m.push(mean(I[c], w, h, r));
    for (c = 0; c < 3; c++) {
      for (i = 0; i < n; i++) t[i] = I[c][i] * a[i];
      ca.push(mean(t, w, h, r));
      for (d = c; d < 3; d++) { for (i = 0; i < n; i++) t[i] = I[c][i] * I[d][i]; C[c + '' + d] = mean(t, w, h, r); }
    }
    for (i = 0; i < n; i++) {
      var q = [m[0][i], m[1][i], m[2][i]], e = eps * eps, xx = C['00'][i] - q[0] * q[0] + e, xy = C['01'][i] - q[0] * q[1], xz = C['02'][i] - q[0] * q[2], yy = C['11'][i] - q[1] * q[1] + e, yz = C['12'][i] - q[1] * q[2], zz = C['22'][i] - q[2] * q[2] + e;
      var u = ca[0][i] - q[0] * ma[i], v = ca[1][i] - q[1] * ma[i], s = ca[2][i] - q[2] * ma[i];
      var k0 = yy * zz - yz * yz, k1 = xz * yz - xy * zz, k2 = xy * yz - xz * yy, det = xx * k0 + xy * k1 + xz * k2;   // never 0: eps stands on the diagonal
      A[0][i] = (k0 * u + k1 * v + k2 * s) / det; A[1][i] = (k1 * u + (xx * zz - xz * xz) * v + (xy * xz - xx * yz) * s) / det; A[2][i] = (k2 * u + (xy * xz - xx * yz) * v + (xx * yy - xy * xy) * s) / det;
      B[i] = ma[i] - A[0][i] * q[0] - A[1][i] * q[1] - A[2][i] * q[2];
    }
    var o = mean(B, w, h, r); for (c = 0; c < 3; c++) { var g = mean(A[c], w, h, r); for (i = 0; i < n; i++) o[i] += g[i] * I[c][i]; }
    return o;
  }
  /* An object from a rough cut-out of the whole picture: m = mw x mh numbers from 0 (ground) to 1 (object), as a trained network gives them.
     It knows what the object is and only roughly where it ends, so it is laid onto the edges of the photo and traced. Where the search by itself
     found the same object, the small holes that it saw are taken over. The object is put first in the list. Null where the cut-out holds nothing, or everything.
     exact: the cut-out is the last word on where the object ends. */
  /* The step onto the edges moves the rim, it must not take a part away: white on a white wall has no edge to hold it. What the rough cut-out In has and M lost is put back
     where it is more than a strip along the rim: where a dot's way out of In and its way to M add up to more than 3% of the picture. */
  function restore(M, In, w, h) {
    var n = w * h, i, d = apart(M, w, h), t = apart(In.map(function (v) { return v ? 0 : 1; }), w, h), most = 0.03 * Math.max(w, h), S = [], put = new Uint8Array(n), q;
    function near(i, f) { var x = i % w, y = (i - x) / w; if (x > 0) f(i - 1); if (x < w - 1) f(i + 1); if (y > 0) f(i - w); if (y < h - 1) f(i + w); }
    for (i = 0; i < n; i++) if (In[i] && !M[i] && d[i] + t[i] > most) { put[i] = 1; S.push(i); }
    for (q = 0; q < S.length; q++) near(S[q], function (j) { if (In[j] && !M[j] && !put[j] && d[j] + t[j] > 0.5 * most) { put[j] = 1; S.push(j); } });
    if (S.length) for (var k = 0; k < 2; k++) S.slice().forEach(function (i) { near(i, function (j) { if (In[j] && !M[j] && !put[j]) { put[j] = 1; S.push(j); } }); });   // up to what is there
    for (i = 0; i < n; i++) if (put[i]) M[i] = 1;
  }
  /* how far each dot lies from the nearest one that is on, in dots, close enough for this */
  function apart(M, w, h) {
    var D = new Float32Array(w * h), x, y, i, s = Math.SQRT2; for (i = 0; i < w * h; i++) D[i] = M[i] ? 0 : 1e6;
    function by(j, c) { if (D[j] + c < D[i]) D[i] = D[j] + c; }
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) { i = y * w + x; if (x) by(i - 1, 1); if (y) { by(i - w, 1); if (x) by(i - w - 1, s); if (x < w - 1) by(i - w + 1, s); } }
    for (y = h - 1; y >= 0; y--) for (x = w - 1; x >= 0; x--) { i = y * w + x; if (x < w - 1) by(i + 1, 1); if (y < h - 1) { by(i + w, 1); if (x) by(i + w - 1, s); if (x < w - 1) by(i + w + 1, s); } }
    return D;
  }
  /* The dots of an object: those that were found, or, for an outline and its holes, what lies inside them. */
  function dots(sc, ob, o, holes) {
    var p = sc.work.p, M = new Uint8Array(p.w * p.h), k; if (!o) { for (k = 0; k < ob.px.length; k++) M[ob.px[k]] = 1; return M; }
    [o].concat(holes).forEach(function (q) {   // even and odd, row by row
      var S = sample(q, 72), y, i, j; for (y = 0; y < p.h; y++) {
        var Y = (y + 0.5) * p.f, C = []; for (i = 0, j = S.length - 1; i < S.length; j = i++) if ((S[i][1] > Y) !== (S[j][1] > Y)) C.push(S[i][0] + (S[j][0] - S[i][0]) * (Y - S[i][1]) / (S[j][1] - S[i][1]));
        C.sort(function (a, b) { return a - b; }); for (i = 0; i + 1 < C.length; i += 2) for (j = Math.max(0, Math.ceil(C[i] / p.f - 0.5)); j < p.w && (j + 0.5) * p.f < C[i + 1]; j++) M[y * p.w + j] ^= 1;
      }
    });
    return M;
  }
  /* Painted with a finger. strokes: [{ path, r }], points in the picture and the reach of the brush there; add them or take them away. ob: the object so far, or null
     where the paint is all there is. hand: { o, holes, o0, holes0 }, its outline and holes as changed by hand and as they were found, or null.
     Gives the new object, first in the list, with .loose, the strokes that do not hang together with it yet, or { why: 'apart' } where the last stroke
     does not, { why: 'same' } where the last stroke changes nothing, or { why: 'nothing' } where nothing of use is left. .touched: the dots of the working picture that hands have changed. */
  function paint(sc, ob, strokes, add, hand) {
    var p = sc.work.p, w = p.w, h = p.h, n = w * h, was = ob ? hand ? dots(sc, ob, hand.o, hand.holes) : dots(sc, ob) : new Uint8Array(n), M = new Uint8Array(was), T = new Uint8Array(n), did = false, i, x, y;
    if (ob && ob.touched) T.set(ob.touched);
    if (hand) { var A = dots(sc, ob, hand.o0, hand.holes0); for (i = 0; i < n; i++) if (A[i] !== was[i]) T[i] = 1; }
    var on = strokes.map(function (s) {
      var R = Math.max(0.75, s.r / p.f), P = s.path.map(function (q) { return [q[0] / p.f - 0.5, q[1] / p.f - 0.5]; }), L = new Uint8Array(n); did = false;
      P.forEach(function (b, i) {
        var a = P[Math.max(0, i - 1)], vx = b[0] - a[0], vy = b[1] - a[1], l = vx * vx + vy * vy;
        for (y = Math.max(0, Math.ceil(Math.min(a[1], b[1]) - R)); y <= Math.min(h - 1, Math.max(a[1], b[1]) + R); y++) for (x = Math.max(0, Math.ceil(Math.min(a[0], b[0]) - R)); x <= Math.min(w - 1, Math.max(a[0], b[0]) + R); x++) {
          var t = l ? Math.max(0, Math.min(1, ((x - a[0]) * vx + (y - a[1]) * vy) / l)) : 0, ex = x - a[0] - t * vx, ey = y - a[1] - t * vy; if (ex * ex + ey * ey <= R * R) { var j = y * w + x; L[j] = 1; if (M[j] !== (add ? 1 : 0)) { did = true; M[j] = add ? 1 : 0; } }
        }
      });
      return L;
    });
    if (!did) return { why: 'same' };
    /* of what hangs together, the piece with the most of the object as it was, and without one the largest */
    function own(pc) { var c = 0; for (var j = 0; j < pc.px.length; j++) c += was[pc.px[j]]; return c; }
    var all = pieces(M, w, h).map(function (pc) { return { pc: pc, own: own(pc) }; }).sort(function (a, b) { return b.own - a.own || b.pc.area - a.pc.area; }), best = all[0] && all[0].pc; if (!best || best.area < 40) return { why: 'nothing' };
    var S = new Uint8Array(n), far; for (i = 0; i < best.px.length; i++) S[best.px[i]] = 1;
    far = strokes.filter(function (s, k) { return add && !on[k].some(function (v, i) { return v && S[i]; }); }); if (far.indexOf(strokes[strokes.length - 1]) >= 0) return { why: 'apart' };
    var d = describe(p, best, 1); if (!d) return { why: 'nothing' }; closer(p, d);
    for (i = 0; i < n; i++) if (S[i] !== was[i]) T[i] = 1;
    d.loose = far; Object.defineProperty(d, 'touched', { value: T, enumerable: false });
    sc.objects = [d].concat(sc.objects.filter(function (q) { return q !== ob; })); sc.objects.forEach(function (q, j) { q.id = j + 1; }); return d;
  }
  /* The gaps inside an object, those too small to be shown as holes too: where in the working picture they are. A small one that strokes of a brush left between them is none:
     it was missed, and the outline goes round it. */
  function gaps(sc, ob) {
    var p = sc.work.p, w = p.w, h = p.h, M = dots(sc, ob), S = [], i, x, y, q, out = []; function go(j) { if (!M[j]) { M[j] = 2; S.push(j); } }
    for (x = 0; x < w; x++) { go(x); go((h - 1) * w + x); } for (y = 0; y < h; y++) { go(y * w); go(y * w + w - 1); }
    for (q = 0; q < S.length; q++) { x = S[q] % w; y = (S[q] - x) / w; if (x) go(S[q] - 1); if (x < w - 1) go(S[q] + 1); if (y) go(S[q] - w); if (y < h - 1) go(S[q] + w); }
    for (i = 0; i < w * h; i++) M[i] = M[i] ? 0 : 1;
    pieces(M, w, h).forEach(function (pc) {
      var T = ob.touched; if (T && pc.px.some(function (j) { return T[j] || (j % w && T[j - 1]) || (j % w < w - 1 && T[j + 1]) || (j >= w && T[j - w]) || (j < w * (h - 1) && T[j + w]); })) return;
      out = out.concat(pc.px);
    });
    return { w: w, h: h, f: p.f, at: out };
  }
  /* legs and handles thinner than the fit allows for would be cut short: then a closer fit is looked for, and the closest one taken */
  function closer(p, o) {
    var off = misfit(o.contour, o.outline).max, t = o.tol, k; for (k = 0; k < 5 && off > 1.3 * o.tol; k++) {
      t = Math.max(0.6 * p.f, t / 1.5); var c = fit(o.contour, t, p.f), d = misfit(o.contour, c).max; if (d < off) { off = d; o.tol = t; o.outline = c; o.err = misfit(o.contour, c).rms; }
    }
  }
  function cutout(sc, m, mw, mh, exact) {
    var wk = sc.work, p = wk && wk.p; if (!p || p.w < 16 || p.h < 16 || !(mw > 1 && mh > 1)) return null;
    var w = p.w, h = p.h, n = w * h, a = new Float32Array(n), x, y, i, k;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      var u = Math.max(0, Math.min(mw - 1.001, (x + 0.5) * p.f / sc.width * mw - 0.5)), v = Math.max(0, Math.min(mh - 1.001, (y + 0.5) * p.f / sc.height * mh - 0.5)), c = Math.floor(u), d = Math.floor(v), fu = u - c, fv = v - d, q = d * mw + c;
      a[y * w + x] = (m[q] * (1 - fu) + m[q + 1] * fu) * (1 - fv) + (m[q + mw] * (1 - fu) + m[q + mw + 1] * fu) * fv;
    }
    function most(M) { var best = null; pieces(tidy(M, w, h), w, h).forEach(function (pc) { if (!best || pc.area > best.area) best = pc; }); return best; }
    var M = new Uint8Array(n); for (i = 0; i < n; i++) M[i] = a[i] > 0.5 ? 1 : 0;
    var rough = most(M); if (!rough || rough.area < Math.max(40, 0.002 * n) || rough.area > 0.95 * n) return null;
    var In = new Uint8Array(n), twin = null, like = 0; for (i = 0; i < rough.area; i++) In[rough.px[i]] = 1;
    sc.objects.forEach(function (o) { var both = 0; for (k = 0; k < o.px.length; k++) both += In[o.px[k]]; var s = both / (rough.area + o.px.length - both); if (s > like) { like = s; twin = o; } });
    var b = a; if (!exact) { [12, 8, 5].forEach(function (r) { b = onEdges(p, b, r, 6); for (i = 0; i < n; i++) b[i] = M[i] = b[i] > 0.5 ? 1 : 0; }); restore(M, In, w, h); }   // from far to near: the first look brings a rim that lies well off back to the edge
    var o = describe(p, most(M) || rough, 0); if (!o) return null;
    closer(p, o);
    /* the same object, found by the search: it sees small holes that the cut-out fills */
    if (like >= 0.86) twin.rings.forEach(function (q) {
      var c = boxOf(sample(q, 48)); c = [(c[0] + c[2]) / 2, (c[1] + c[3]) / 2];
      if (inside(o.contour, c[0], c[1]) && !o.rings.some(function (g) { return inside(sample(g, 48), c[0], c[1]); })) { o.rings.push(q); o.holes++; var S = sample(q, 48); o.px = o.px.filter(function (j) { return !inside(S, (j % w + 0.5) * p.f, (Math.floor(j / w) + 0.5) * p.f); }); }
    });
    sc.objects = [o].concat(sc.objects.filter(function (q) { var both = 0; for (k = 0; k < q.px.length; k++) both += In[q.px[k]]; return both < 0.5 * q.px.length; }));   // what lies on the object is a part of it, not another object
    sc.objects.forEach(function (q, j) { q.id = j + 1; });
    return o;
  }

  /* The pixels that look more like the spot at (x, y) than like the background, as far as they hang together with it: an object
     the search missed, or one of two objects that touch and differ in colour. The new object is added to the list. */
  function part(sc, x, y) {
    var wk = sc.work; if (!wk || !wk.D) return null;
    var p = wk.p, gx = Math.floor(x / p.f), gy = Math.floor(y / p.f); if (gx < 1 || gy < 1 || gx >= p.w - 1 || gy >= p.h - 1) return null;
    var q0 = gy * p.w + gx, col = [0, 0, 0], c, i, dx, dy, here = 0;
    for (c = 0; c < 3; c++) { for (dy = -1; dy <= 1; dy++) for (dx = -1; dx <= 1; dx++) col[c] += p.ch[c][q0 + dy * p.w + dx] / 9; }
    for (dy = -1; dy <= 1; dy++) for (dx = -1; dx <= 1; dx++) here += wk.D[q0 + dy * p.w + dx] / 9;
    if (here < Math.max(5, 0.5 * wk.floor)) return null;   // the spot looks like the background
    var M = new Uint8Array(p.w * p.h), lim = Math.max(0.35 * here, 8);
    for (i = 0; i < p.w * p.h; i++) {
      var d = hyp(p.ch[0][i] - col[0], p.ch[1][i] - col[1], p.ch[2][i] - col[2]);
      M[i] = d < wk.D[i] && d < lim ? 1 : 0;
    }
    M[q0] = 1;
    var T = tidy(M, p.w, p.h); T[q0] = 1;
    var pcs = pieces(T, p.w, p.h), mine = null;
    pcs.forEach(function (pc) { if (!mine && pc.px.indexOf(q0) >= 0) mine = pc; });
    if (!mine || mine.area < Math.max(40, 0.003 * p.w * p.h) || mine.edges >= 3 || mine.across) return null;
    var o = describe(p, mine, sc.objects.length + 1);
    if (o) { o.picked = true; sc.objects.push(o); }
    return o;
  }

  return { VERSION: VERSION, scan: scan, at: at, part: part, cutout: cutout, paint: paint, gaps: gaps, grow: grow, wider: wider, join: join, hole: hole, fit: fit, square: square, turn: turn, sample: sample, toMetres: toMetres, misfit: misfit, arcOf: arcOf };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = FEMPhoto;
