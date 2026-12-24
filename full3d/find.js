/* Full 3D object: the object finder once more, on this page and not in a worker, the way ../photo3d/page.js runs it. Photo in the app asks cut.js first; where a phone does not let that
   one run beside the app, the object comes from its colours alone, and parts of it are lost. Here there is more room.
   Gets the photo as keep.js tells it and gives it back with the finder's answer as its cut-out, or null where it saw nothing. */
globalThis.FEMFind = async function (photo, say) {
  'use strict';
  var n = 320, w = photo.w, h = photo.h, px = new Uint8ClampedArray(photo.px), i, x, y, c = document.createElement('canvas'), s = document.createElement('canvas'), g, im;
  for (i = 3; i < px.length; i += 4) px[i] = 255;
  c.width = w; c.height = h; g = c.getContext('2d'); im = g.createImageData(w, h); im.data.set(px); g.putImageData(im, 0, 0);
  s.width = s.height = n; g = s.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, n, n);
  var got = await Promise.all([P3DStore.file('https://huggingface.co/edgetools/u2netp/resolve/25dee37ab19c5b6ad64ba6578eba63f1ae07720c/u2netp.onnx', say), import('https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort.wasm.min.mjs')]), ort = got[1], feed = {};
  ort.env.logLevel = 'error'; ort.env.wasm.numThreads = 1;
  var net = await ort.InferenceSession.create(got[0], { executionProviders: ['wasm'] }); feed[net.inputNames[0]] = new ort.Tensor('float32', P3D.forCut(g.getImageData(0, 0, n, n).data, n), [1, 3, n, n]);
  var out = await net.run(feed), m = P3D.tidy(out[net.outputNames[0]].data, n); await net.release(); if (!(m.share > 0)) return null;
  for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
    var u = Math.max(0, Math.min(n - 1.001, (x + 0.5) * n / w - 0.5)), v = Math.max(0, Math.min(n - 1.001, (y + 0.5) * n / h - 0.5)), a = Math.floor(u), b = Math.floor(v), fu = u - a, fv = v - b, o = b * n + a;
    px[4 * (y * w + x) + 3] = 255 * ((m.m[o] * (1 - fu) + m.m[o + 1] * fu) * (1 - fv) + (m.m[o + n] * (1 - fu) + m.m[o + n + 1] * fu) * fv);
  }
  return { px: px, w: w, h: h, made: photo.made, by: 'the network, on the page of the full 3D object.' };
};
