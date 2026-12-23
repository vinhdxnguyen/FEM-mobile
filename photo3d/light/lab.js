/* Photo to 3D, to find out how few digits the network can be kept in: rounds its weights to fewer bits as they are read, and compares what comes out with the first run of the same picture.
   Opened with ?bits=8,6,5 behind the page's address: one run for each. "6.4" keeps the wide steps in 4 bits and the rest in 6. */
globalThis.P3DLab = function (bits, id, say) {
  'use strict';
  var parts = String(bits).split('.').map(Number), few = parts[0], wide = parts[1] || few, seen = new Set(), plain = 0, packed = 0, first = bits === 8 || bits === 88, ones = 0, all = 0;   // 88: 8 bits, with the large steps left whole
  function half(x) { if (!x) return 0; var e = Math.pow(2, Math.floor(Math.log2(Math.abs(x))) - 10); return Math.round(x / e) * e; }   // as a number of 16 bits keeps it
  function need(q) { var c = new Float64Array(256), h = 0, i; for (i = 0; i < q.length; i++) c[q[i]]++; for (i = 0; i < 256; i++) if (c[i]) h -= c[i] * Math.log2(c[i] / q.length); return h; }   // bits that a good packer needs
  /* 32 numbers share a scale and a zero. For each group the range that loses least is taken, a little inside the full one. */
  function round(q, s, z, B) {
    var top = Math.pow(2, B) - 1, t, tries = B > 5 ? [1, 0.95, 0.9] : [1, 0.94, 0.88, 0.82, 0.76, 0.7], u = new Float32Array(32), i, b, k;
    for (b = 0; b < s.length; b++) {
      var lo = 0, hi = 0, best = Infinity, sc = 1, ze = 0; for (i = 0; i < 32; i++) { u[i] = q[32 * b + i] - z[b]; if (u[i] < lo) lo = u[i]; if (u[i] > hi) hi = u[i]; }
      if (hi > lo) for (k = 0; k < tries.length; k++) {
        var c = (hi - lo) * tries[k] / top, o = Math.max(0, Math.min(top, Math.round(-lo * tries[k] / c))), err = 0;
        for (i = 0; i < 32; i++) { t = Math.max(0, Math.min(top, Math.round(u[i] / c) + o)), d = (t - o) * c - u[i]; err += d * d; }
        if (err < best) { best = err; sc = c; ze = o; }
      }
      for (i = 0; i < 32; i++) { t = Math.max(0, Math.min(top, Math.round(u[i] / sc) + ze)); q[32 * b + i] = t; }
      z[b] = ze; s[b] = half(s[b] * sc);
    }
  }
  return {
    change: function (N, p, part, w) {
      var here = new Set(); all = N.size;
      for (var i = p.first; i <= p.last; i++) {
        var n = N.nodes[i]; if (n.op !== 'MatMulNBits' || here.has(n.in[1])) continue; here.add(n.in[1]); var twice = seen.has(n.in[1]); seen.add(n.in[1]);
        var at = n.in.slice(1, 4).map(function (x) { return part.to.get(x); }), size = n.in.slice(1, 4).map(function (x) { return N.weights.get(x).size; }), m = size[0] / 32;
        if (at.some(function (x) { return x === undefined; }) || size[1] !== 4 * m || size[2] !== m) { say('  left as it is: ' + size.join(', ')); continue; }
        var B = size[0] > 3e6 ? wide : few, over = m * (16 + B);
        var q = w.subarray(at[0], at[0] + size[0]), s = new Float32Array(w.slice(at[1], at[1] + size[1]).buffer), z = w.subarray(at[2], at[2] + m); if (!first) { round(q, s, z, B); w.set(new Uint8Array(s.buffer), at[1]); }
        if (!twice) { plain += (m * 32 * B + over) / 8; packed += (need(q) + over) / 8; ones += size[0] + size[1] + size[2]; }
      }
    },
    field: async function (T) {
      var f = await P3DStore.get('first-field'); if (bits === 88 || (first && !(f && f.id === id && f.by === 88))) return P3DStore.put('first-field', { id: id, by: bits, T: T.slice() });
      if (!f || f.id !== id) return; var a = 0, b = 0, c = 0; for (var i = 0; i < T.length; i++) { a += T[i] * f.T[i]; b += T[i] * T[i]; c += f.T[i] * f.T[i]; }
      say('  RESULT ' + bits + ' bits: field alike ' + (a / Math.sqrt(b * c)).toFixed(5));
    },
    grid: async function (F) {
      var text = '  RESULT ' + bits + ' bits: ' + ((plain + (all - ones) / 2) / 1e6).toFixed(0) + ' MB, packed ' + ((packed + (all - ones) / 2) / 1e6).toFixed(0) + ' MB, of it ' + ((all - ones) / 2e6).toFixed(0) + ' MB not rounded';   // the rest in half precision
      var f = await P3DStore.get('first-grid'); if (bits === 88 || (first && !(f && f.id === id && f.by === 88))) await P3DStore.put('first-grid', { id: id, by: bits, F: F.slice() });
      else { if (f && f.id === id) { var both = 0, any = 0, mine = 0, old = 0; for (var i = 0; i < F.length; i++) { var x = F[i] > 0, y = f.F[i] > 0; if (x && y) both++; if (x || y) any++; if (x) mine++; if (y) old++; } text += ', shape in common ' + (100 * both / any).toFixed(1) + '%, volume ' + (100 * mine / old).toFixed(1) + '%'; } }
      say(text);
    }
  };
};

/* Things of known size, drawn as a camera would see them: name, picture, true tilt in degrees and true [width, height, depth]. */
globalThis.P3DThings = function (name) {
  'use strict';
  function box(p, c, h, r) { var a = Math.abs(p[0] - c[0]) - h[0] + r, b = Math.abs(p[1] - c[1]) - h[1] + r, d = Math.abs(p[2] - c[2]) - h[2] + r; return Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(d, 0)) + Math.min(Math.max(a, b, d), 0) - r; }
  function round(p, c, k, R, h) { var q = [p[0] - c[0], p[1] - c[1], p[2] - c[2]], a = Math.hypot(q[(k + 1) % 3], q[(k + 2) % 3]) - R, b = Math.abs(q[k]) - h; return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0); }
  var two = [-1, 1], all = {
    table: [[2.6, 1.5, 1.55], [0.84, 0.82, 1.24], [[176, 112, 60]], function (p) { var d = box(p, [0, 0, 0.32], [0.62, 0.42, 0.035], 0.01); two.forEach(function (a) { two.forEach(function (b) { d = Math.min(d, box(p, [a * 0.55, b * 0.35, -0.09], [0.04, 0.04, 0.375], 0.01)); }); }); return [d]; }],
    car: [[2.1, -1.5, 0.95], [0.64, 0.56, 1.44], [[190, 30, 35], [60, 75, 90], [35, 35, 38]], function (p) { var w = 9; two.forEach(function (a) { two.forEach(function (b) { w = Math.min(w, round(p, [a * 0.45, b * 0.27, -0.17], 1, 0.13, 0.05)); }); }); return [box(p, [0, 0, -0.05], [0.72, 0.3, 0.13], 0.07), box(p, [-0.05, 0, 0.14], [0.38, 0.25, 0.12], 0.08), w]; }],
    mug: [[1.7, 1, 0.95], [0.87, 0.72, 0.6], [[40, 110, 180]], function (p) { var t = Math.hypot(Math.hypot(p[1] - 0.36, p[2]) - 0.17, p[0]) - 0.04; t = Math.max(t, 0.27 - Math.hypot(p[0], p[1])); return [Math.min(Math.max(round(p, [0, 0, 0], 2, 0.3, 0.36), -round(p, [0, 0, 0.06], 2, 0.26, 0.36)), t)]; }],
    chair: [[2.3, 1.4, 0.8], [0.6, 1.34, 0.61], [[200, 160, 90], [120, 80, 45]], function (p) { var w = 9; two.forEach(function (a) { two.forEach(function (b) { w = Math.min(w, box(p, [a * 0.25, b * 0.25, -0.36], [0.035, 0.035, 0.3], 0.01)); }); }); return [Math.min(box(p, [0, 0, -0.05], [0.3, 0.3, 0.035], 0.02), box(p, [-0.28, 0, 0.32], [0.03, 0.3, 0.36], 0.02)), w]; }]
  }, o = all[name]; if (!o) throw new Error('There is no ' + name + ' to try.');
  var n = 400, c = document.createElement('canvas'), g, im, cam = o[0], far = Math.hypot(cam[0], cam[1], cam[2]), f = cam.map(function (v) { return -v / far; }), l = Math.hypot(f[0], f[1]), r = [f[1] / l, -f[0] / l, 0], u = [r[1] * f[2], -r[0] * f[2], r[0] * f[1] - r[1] * f[0]], s = Math.tan(19 * Math.PI / 180), x, y, k;
  c.width = c.height = n; g = c.getContext('2d'); im = g.createImageData(n, n); function near(p) { return Math.min.apply(null, o[3](p)); }
  for (y = 0; y < n; y++) for (x = 0; x < n; x++) {
    var a = (2 * (x + 0.5) / n - 1) * s, b = (1 - 2 * (y + 0.5) / n) * s, d = [0, 1, 2].map(function (k) { return f[k] + a * r[k] + b * u[k]; }), m = Math.hypot(d[0], d[1], d[2]), t = far - 1.3, p = null, v = 1, i = 4 * (y * n + x), col = [205, 210, 205].map(function (q) { return q * (1 - 0.15 * y / n); });
    for (k = 0; k < 90 && t < far + 1.4; k++) { p = [cam[0] + t * d[0] / m, cam[1] + t * d[1] / m, cam[2] + t * d[2] / m]; v = near(p); if (v < 0.002) break; t += 0.95 * v; }
    if (v < 0.004) {
      var N = [0, 1, 2].map(function (k) { var q = p.slice(), w = p.slice(); q[k] += 2e-3; w[k] -= 2e-3; return near(q) - near(w); }), h = Math.hypot(N[0], N[1], N[2]) || 1, L = 0.38 + 0.62 * Math.max(0, (0.5 * N[0] - 0.4 * N[1] + 0.8 * N[2]) / h / 1.025), parts = o[3](p); col = o[2][parts.indexOf(Math.min.apply(null, parts))].map(function (q) { return q * L; });
    }
    im.data[i] = col[0]; im.data[i + 1] = col[1]; im.data[i + 2] = col[2]; im.data[i + 3] = 255;
  }
  g.putImageData(im, 0, 0); return { name: name, picture: c, size: o[1], tilt: Math.asin(cam[2] / far) * 180 / Math.PI };
};
