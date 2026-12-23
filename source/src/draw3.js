/* The picture of the 3D screens: a small depth-buffer renderer. Both screens draw with it, so there is one picture in memory however
   often you go from one to the other. It fills triangles and marks lines given as numbers of points, in arrays of places on the
   screen (x to the right, y down, z towards the eye), and keeps for every row the stretch that was drawn on: only those stretches are
   cleared, searched for outlines and sent to the screen. No DOM beyond the canvas it is shown on. */
var FEMDraw = (function () {
  'use strict';
  var ceil = Math.ceil, floor = Math.floor;
  var E = -1e-5;   // how far outside a triangle, as a share of it, a pixel still counts: two triangles side by side then leave no gap
  var bw = 0, bh = 0, img = null, px = null, zb = null, idb = null, em = null, all = null;   // all: the buffers at their whole size
  var LL = null, LR = null, PL = null, PR = null, shown = null;   // each row's first and last pixel: of the layer being drawn, of the whole picture; the box that is on the canvas
  var P8 = new Uint8ClampedArray(4), P32 = new Uint32Array(P8.buffer);
  var id = 0, col = 0, lut = null, shade = 1, alpha = 255, lastK = -1, lastC = 0, cut = null, cutE = 0;

  /* ---------- the buffers ---------- */
  /* An empty picture of w by h pixels. With w1 and h1, no larger than w and h, the picture is that size and lies in the first part of
     the same memory: going from one to the other and back makes no new buffers. */
  function size(ctx, w, h, w1, h1) {
    if (!all || all.w !== w || all.h !== h) {
      free();   // the old ones can go before the new ones are made
      all = { w: w, h: h, img: ctx.createImageData(w, h), zb: new Float32Array(w * h), idb: new Int16Array(w * h), em: new Uint8Array(w * h),
        LL: new Int32Array(h), LR: new Int32Array(h), PL: new Int32Array(h), PR: new Int32Array(h) };
    }
    bw = w1 || w; bh = h1 || h; img = all.img; zb = all.zb; idb = all.idb; em = all.em; LL = all.LL; LR = all.LR; PL = all.PL; PR = all.PR;
    if (bw !== w || bh !== h) {
      var n = bw * bh, d = img.data;
      try { img = new ImageData(new Uint8ClampedArray(d.buffer, d.byteOffset, 4 * n), bw, bh); } catch (e) { img = ctx.createImageData(bw, bh); }   // older browsers: a small picture of its own
      zb = zb.subarray(0, n); idb = idb.subarray(0, n); em = em.subarray(0, n); LL = LL.subarray(0, bh); LR = LR.subarray(0, bh); PL = PL.subarray(0, bh); PR = PR.subarray(0, bh);
    }
    px = new Uint32Array(img.data.buffer, img.data.byteOffset, bw * bh);
    px.fill(0); zb.fill(-Infinity); idb.fill(0); em.fill(0); LL.fill(bw); LR.fill(-1); PL.fill(bw); PR.fill(-1); shown = null;
    return { img: img, zb: zb, idb: idb };
  }
  function free() { all = img = px = zb = idb = em = LL = LR = PL = PR = shown = null; bw = bh = 0; }
  function join() { for (var y = 0; y < bh; y++) { if (LL[y] < PL[y]) PL[y] = LL[y]; if (LR[y] > PR[y]) PR[y] = LR[y]; } }
  /* start a layer: what is drawn next lies over the picture so far, whatever its depth */
  function layer() {
    join();
    for (var y = 0; y < bh; y++) if (LR[y] >= 0) { var o = y * bw; zb.fill(-Infinity, o + LL[y], o + LR[y] + 1); idb.fill(0, o + LL[y], o + LR[y] + 1); LL[y] = bw; LR[y] = -1; }
  }
  /* an empty picture */
  function clear() {
    layer();
    for (var y = 0; y < bh; y++) if (PR[y] >= 0) { px.fill(0, y * bw + PL[y], y * bw + PR[y] + 1); PL[y] = bw; PR[y] = -1; }
  }
  /* a copy of the picture as it is now, and that copy put back as the whole picture */
  function keep() {
    join(); var n = 0, y, c;
    for (y = 0; y < bh; y++) if (PR[y] >= 0) n += PR[y] - PL[y] + 1;
    c = { w: bw, h: bh, L: PL.slice(), R: PR.slice(), px: new Uint32Array(n) };
    for (y = 0, n = 0; y < bh; y++) if (PR[y] >= 0) { c.px.set(px.subarray(y * bw + PL[y], y * bw + PR[y] + 1), n); n += PR[y] - PL[y] + 1; }
    return c;
  }
  function put(c) {
    clear();
    for (var y = 0, n = 0; y < bh; y++) if (c.R[y] >= 0) { var m = c.R[y] - c.L[y] + 1; px.set(c.px.subarray(n, n + m), y * bw + c.L[y]); n += m; }
    PL.set(c.L); PR.set(c.R);
  }
  /* the picture goes to the canvas: the box around what is drawn now and what was there before */
  function show(ctx) {
    join(); var x0 = bw, x1 = -1, y0 = bh, y1 = -1, y;
    for (y = 0; y < bh; y++) if (PR[y] >= 0) { if (y < y0) y0 = y; y1 = y; if (PL[y] < x0) x0 = PL[y]; if (PR[y] > x1) x1 = PR[y]; }
    var now = y1 >= 0 ? [x0, y0, x1, y1] : null, b = !shown ? now : !now ? shown : [Math.min(x0, shown[0]), Math.min(y0, shown[1]), Math.max(x1, shown[2]), Math.max(y1, shown[3])];
    if (b) ctx.putImageData(img, 0, 0, b[0], b[1], b[2] - b[0] + 1, b[3] - b[1] + 1);
    shown = now;
  }

  /* ---------- how the next triangles look ---------- */
  function pack(r, g, b, a) { P8[0] = r; P8[1] = g; P8[2] = b; P8[3] = a; return P32[0]; }
  function flat(r, g, b, a, n) { col = pack(r, g, b, a); lut = null; id = n; }
  /* coloured by a value from 0 to 1 at every corner: table has 256 colours, darkened by sh */
  function toned(table, sh, a, n) { if (lut !== table || shade !== sh || alpha !== a) { lut = table; shade = sh; alpha = a; lastK = -1; } id = n; }
  /* the section plane: from here on, C at a point above e means the point is cut away (null for no plane) */
  function clip(C, e) { cut = C; cutE = e; }

  /* ---------- a triangle: points a, b, c of X, Y, Z, and its values ta, tb, tc of T ----------
     On every row the first and the last pixel are worked out from its three sides (and the plane), then the stretch between is filled. */
  function tri(X, Y, Z, a, b, c, T, ta, tb, tc) {
    var ax = X[a], ay = Y[a], bx = X[b], by = Y[b], cx = X[c], cy = Y[c], area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (!(area > 1e-9 || area < -1e-9)) return;
    var x0 = ax, x1 = ax, y0 = ay, y1 = ay;
    if (by < y0) y0 = by; else if (by > y1) y1 = by; if (cy < y0) y0 = cy; else if (cy > y1) y1 = cy;
    var g = 1e-3 + 2e-5 * (y1 - y0); y0 = ceil(y0 - 0.5 - g); y1 = floor(y1 - 0.5 + g); if (y0 < 0) y0 = 0; if (y1 > bh - 1) y1 = bh - 1; if (y0 > y1) return;
    if (bx < x0) x0 = bx; else if (bx > x1) x1 = bx; if (cx < x0) x0 = cx; else if (cx > x1) x1 = cx;
    g = 1e-3 + 2e-5 * (x1 - x0); x0 = ceil(x0 - 0.5 - g); x1 = floor(x1 - 0.5 + g); if (x0 < 0) x0 = 0; if (x1 > bw - 1) x1 = bw - 1; if (x0 > x1) return;
    var inv = 1 / area, d0 = (by - cy) * inv, d1 = (cy - ay) * inv, d2 = -d0 - d1, r0 = 1 / d0, r1 = 1 / d1, r2 = 1 / d2, n = x1 - x0, X0 = x0 + 0.5;
    var e0 = (cx - bx) * inv, e1 = (ax - cx) * inv, f0 = (by - cy) * inv * (X0 - bx), f1 = (cy - ay) * inv * (X0 - cx);
    var za = Z[a], zc = Z[b], ze = Z[c], dz = d0 * za + d1 * zc + d2 * ze, ka = 0, kb = 0, kc = 0, dk = 0, rk = 0, va = 0, vb = 0, vc = 0, dv = 0;
    var C = cut, tone = lut, id1 = id, col1 = col;
    if (C) { ka = C[a]; kb = C[b]; kc = C[c]; dk = -(d0 * ka + d1 * kb + d2 * kc); rk = 1 / dk; }
    if (tone) { va = T[ta]; vb = T[tb]; vc = T[tc]; dv = d0 * va + d1 * vb + d2 * vc; }
    for (var y = y0 | 0; y <= y1; y++) {
      var py = y + 0.5, w0 = e0 * (py - by) + f0, w1 = e1 * (py - cy) + f1, w2 = 1 - w0 - w1, lo = 0, hi = n, k;
      if (d0 > 0) { k = (E - w0) * r0; if (k > lo) lo = k; } else if (d0 < 0) { k = (E - w0) * r0; if (k < hi) hi = k; } else if (w0 < E) continue;
      if (d1 > 0) { k = (E - w1) * r1; if (k > lo) lo = k; } else if (d1 < 0) { k = (E - w1) * r1; if (k < hi) hi = k; } else if (w1 < E) continue;
      if (d2 > 0) { k = (E - w2) * r2; if (k > lo) lo = k; } else if (d2 < 0) { k = (E - w2) * r2; if (k < hi) hi = k; } else if (w2 < E) continue;
      if (C) { var v = cutE - (w0 * ka + w1 * kb + w2 * kc); if (dk > 0) { k = -v * rk; if (k > lo) lo = k; } else if (dk < 0) { k = -v * rk; if (k < hi) hi = k; } else if (v < 0) continue; }
      if (!(lo <= hi)) continue;
      var i0 = ceil(lo) | 0, i1 = floor(hi) | 0; if (i0 > i1) continue;
      var xa = x0 + i0, xb = x0 + i1, o = y * bw + xa, oe = y * bw + xb;
      if (xa < LL[y]) LL[y] = xa; if (xb > LR[y]) LR[y] = xb;
      w0 += d0 * i0; w1 += d1 * i0; w2 = 1 - w0 - w1;
      var z = w0 * za + w1 * zc + w2 * ze;
      if (tone) {
        var t = w0 * va + w1 * vb + w2 * vc;
        for (; o <= oe; o++, z += dz, t += dv) if (z > zb[o]) {
          zb[o] = z; idb[o] = id1; var q = t <= 0 ? 0 : t >= 1 ? 255 : (t * 255) | 0;
          if (q !== lastK) { lastK = q; q = 3 * q; lastC = pack(tone[q] * shade, tone[q + 1] * shade, tone[q + 2] * shade, alpha); }
          px[o] = lastC;
        }
      } else for (; o <= oe; o++, z += dz) if (z > zb[o]) { zb[o] = z; idb[o] = id1; px[o] = col1; }
    }
  }
  /* The line from point a to point b, marked only where it lies on what is in front (no more than near behind it). */
  function line(X, Y, Z, a, b, near) {
    var x0 = X[a], y0 = Y[a], z0 = Z[a], x1 = X[b], y1 = Y[b], dx = x1 - x0, dy = y1 - y0, n = ceil(Math.max(dx < 0 ? -dx : dx, dy < 0 ? -dy : dy)), i, x, y, o;
    if ((x0 <= -1 && x1 <= -1) || (y0 <= -1 && y1 <= -1) || (x0 >= bw && x1 >= bw) || (y0 >= bh && y1 >= bh)) return;
    if (n < 1) n = 1; if (!(n <= 6000)) return;
    var sx = dx / n, sy = dy / n, sz = (Z[b] - z0) / n, C = cut, k0 = C ? C[a] : 0, dk = C ? C[b] - k0 : 0; z0 += near;
    for (i = 0; i <= n; i++) {
      if (C && k0 + dk * i / n > cutE) continue;   // beyond the section plane
      x = (x0 + sx * i) | 0; y = (y0 + sy * i) | 0; if (x < 0 || y < 0 || x >= bw || y >= bh) continue;
      o = y * bw + x; if (idb[o] && z0 + sz * i >= zb[o]) em[o] |= 1;
    }
  }
  /* mark the pixels where one number (id) meets another */
  function outline() {
    for (var y = 1; y < bh; y++) {
      var a = Math.max(1, Math.min(LL[y], LL[y - 1])), b = Math.min(bw - 1, Math.max(LR[y] + 1, LR[y - 1]));
      if (a > b) continue;
      var o = y * bw + a, oe = y * bw + b, left = idb[o - 1];
      for (; o <= oe; o++) { var n = idb[o], up = idb[o - bw]; if (n !== left) { em[n ? o : o - 1] |= 2; left = n; } if (n !== up) em[n ? o : o - bw] |= 2; }
    }
  }
  /* darken the marked pixels, a line to kLine of its colour and an outline to kOut */
  var DK = {};
  function dark(k) { var t = DK[k]; if (!t) { t = DK[k] = new Uint8ClampedArray(256); for (var i = 0; i < 256; i++) t[i] = i * k; } return t; }
  function marks(kLine, kOut) {
    var A = dark(kLine), B = dark(kOut);
    for (var y = 0; y < bh; y++) if (LR[y] >= 0) for (var o = y * bw + LL[y], oe = y * bw + LR[y]; o <= oe; o++) if (em[o]) {
      var t = em[o] & 2 ? B : A, c = px[o], a = c >>> 24; em[o] = 0;
      px[o] = (t[c & 255] | t[(c >>> 8) & 255] << 8 | t[(c >>> 16) & 255] << 16 | (a < 200 ? 200 : a) << 24) >>> 0;
    }
  }
  return { size: size, free: free, clear: clear, layer: layer, keep: keep, put: put, show: show, flat: flat, toned: toned, clip: clip, tri: tri, line: line, outline: outline, marks: marks };
})();
