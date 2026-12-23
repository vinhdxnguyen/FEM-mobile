/* Photo to 3D, the page: takes a photo, cuts the object out, downloads the network in pieces that stay on the device, builds the shape and shows it.
   Every step is written to a report that outlives the page, so a try that ends with the page being closed by the phone still says where it was. */
(function () {
  'use strict';
  var LIB = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/', PLAIN = LIB + 'ort.wasm.min.mjs', FAST = LIB + 'ort.webgpu.min.mjs';   // the first runs on the processor only and is the steadier one on a phone
  var CUT = 'https://huggingface.co/edgetools/u2netp/resolve/25dee37ab19c5b6ad64ba6578eba63f1ae07720c/u2netp.onnx';
  var NET = 'https://huggingface.co/cgb/triposr-onnx-webgpu/resolve/6f63d20348a169e9a2f04bdd8c520816dd3200e0/';
  var GRID = 96, MOST = 16e6, MANY = 32, SIZE = 490, S = globalThis.P3DStore;
  function $(id) { return document.getElementById(id); }
  function show(id, on) { $(id).hidden = !on; }

  var PHONE = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);   // there the graphics chip's way has a known fault, so the processor comes first
  var LAB = (/[?&]bits=([\d.,]+)/.exec(location.search) || ['', ''])[1].split(',').filter(Boolean).map(Number);
  var THINGS = (/[?&]things=([a-z,]+)/.exec(location.search) || ['', ''])[1].split(',').filter(Boolean), thing = null;   // drawn things of known size to try it on, with no photo at all

  /* Several processor threads need two headers that only the helper beside this page can add, so the very first visit loads the page once more. */
  var isolated = globalThis.crossOriginIsolated === true;
  function settle(greet) {   // greet: what the page does once it is sure not to be loaded again
    var again = false; try { again = !!sessionStorage.getItem('photo3dl-again'); } catch (e) { again = true; }
    if (isolated || again || !navigator.serviceWorker) { greet(); return; }
    var late = setTimeout(function () { late = 0; greet(); }, 6000);
    navigator.serviceWorker.register('sw.js').then(function () { return navigator.serviceWorker.ready; }).then(function () {
      if (!late || busy || image) return; clearTimeout(late); sessionStorage.setItem('photo3dl-again', '1'); location.reload();
    }).catch(function (e) { if (late) { clearTimeout(late); greet(); } });
  }

  /* ---------- the report ---------- */
  var lines = [], t0 = performance.now(), busy = false;
  function keep(k, v) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* a private window may refuse */ } }
  function kept(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function say(text, part) {
    var step = text.trim(); if (busy) { $('stage').textContent = step; if (part === undefined) $('bar').removeAttribute('value'); else $('bar').value = part; if (!/^ /.test(text)) keep('photo3dl-at', step); }
    if (THINGS.length && !/RESULT|Highest|Processor|STOPPED|COMPARED|left as|Field|DONE/.test(text)) return;
    if (part !== undefined && !/^ |^Part/.test(text)) return;   // progress of one step is shown, not written down
    lines.push(((performance.now() - t0) / 1000).toFixed(1).padStart(6) + ' s  ' + text); $('log').value = lines.join('\n'); $('log').scrollTop = 1e6; keep('photo3dl-log', lines.join('\n'));
  }
  function start(text) { busy = true; show('busy', true); show('fail', false); show('gone', false); $('pick').classList.add('off'); $('file').disabled = $('go').disabled = $('slow').disabled = $('drop').disabled = true; say(text); awake(true); }
  function stop(err) {
    busy = false; show('busy', false); $('pick').classList.remove('off'); $('file').disabled = $('go').disabled = $('slow').disabled = $('drop').disabled = false; keep('photo3dl-at', null); awake(false);
    if (err) { S.del('run'); var why = String(err && err.message || err).slice(0, 600); say('STOPPED: ' + why); $('bad').textContent = 'It stopped: ' + why.slice(0, 200); show('fail', true); }
  }
  var lock = null;
  function awake(on) { if (on && navigator.wakeLock) navigator.wakeLock.request('screen').then(function (l) { if (busy) lock = l; else l.release(); }, function () {}); else if (!on && lock) { lock.release(); lock = null; } }
  document.addEventListener('visibilitychange', function () { if (busy) { say('  page ' + (document.hidden ? 'hidden' : 'shown again')); keep('photo3dl-hidden', document.hidden ? '1' : null); if (!document.hidden) awake(true); } });

  /* ---------- the library and what the device offers ---------- */
  var plain = null, card = null;
  async function device() {
    say('Browser: ' + navigator.userAgent); say('Screen ' + screen.width + ' x ' + screen.height + ' at ' + devicePixelRatio);
    card = null; try { card = navigator.gpu && await navigator.gpu.requestAdapter(); } catch (e) { /* counts as none */ }
    if (card) {
      var l = card.limits, i = card.info || {};
      say('Graphics: ' + [i.vendor, i.architecture, i.description].filter(Boolean).join(' ') + ', largest buffer ' + P3D.mb(l.maxBufferSize) + ' MB, bound ' + P3D.mb(l.maxStorageBufferBindingSize) + ' MB, f16 ' + (card.features.has('shader-f16') ? 'yes' : 'no'));
    } else say('No WebGPU in this browser' + (navigator.gpu ? ' (no graphics chip given)' : ''));
    say('Processor: ' + (navigator.hardwareConcurrency || '?') + ' cores told, several at once ' + (isolated ? 'allowed' : 'not allowed'));
    try { var q = await navigator.storage.estimate(); say('Storage: ' + P3D.mb(q.usage) + ' MB used of ' + P3D.mb(q.quota) + ' MB'); } catch (e) { /* not told */ }
  }
  async function library(url) { var t = performance.now(); say('Loading the library'); var got = await import(url); got.env.logLevel = 'error'; got.env.wasm.numThreads = 1; say('  library ' + P3D.sec(performance.now() - t)); return got; }

  /* ---------- the photo ---------- */
  var image = null;
  function drawn(img, w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; var g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, w, h); return g.getImageData(0, 0, w, h).data; }
  function seen() {
    var g = $('seen').getContext('2d'), d = g.createImageData(512, 512); for (var i = 0; i < 512 * 512; i++) { d.data[4 * i] = 255 * image[i]; d.data[4 * i + 1] = 255 * image[512 * 512 + i]; d.data[4 * i + 2] = 255 * image[2 * 512 * 512 + i]; d.data[4 * i + 3] = 255; }
    g.putImageData(d, 0, 0);
  }
  function mark() { var h = 7; for (var i = 0; i < image.length; i += 97) h = (h * 31 + Math.round(image[i] * 255)) % 1000003; return h; }   // tells one picture from another
  async function photo(f, picture) {
    show('last', false); show('two', false); show('three', false); image = null; keep('photo3dl-tries', null); keep('photo3dl-one', null); if (!picture) { lines = []; t0 = performance.now(); } start(picture ? 'Drawing the ' + thing.name : 'Opening the photo');
    var url = f ? URL.createObjectURL(f) : '', img = picture || new Image();
    try {
      if (!picture) await new Promise(function (ok, no) { img.onload = ok; img.onerror = function () { no(new Error('This photo could not be opened.')); }; img.src = url; });
      var W = img.naturalWidth || img.width, H = img.naturalHeight || img.height, k = Math.min(1, 1024 / Math.max(W, H)), w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k)), px = drawn(img, w, h), clear = 0, i, n = 320;
      say('Photo ' + W + ' x ' + H); for (i = 3; i < px.length; i += 4) if (px[i] < 20) clear++;
      await device();
      if (clear > 0.02 * w * h) say('The object is already cut out');
      else {
        say('Getting the cut-out network'); var b = await S.file(CUT, say); plain = plain || await library(PLAIN); var t = performance.now(); say('Cutting the object out'); await rest();
        var s = await plain.InferenceSession.create(b, { executionProviders: ['wasm'] }), feed = {}; feed[s.inputNames[0]] = new plain.Tensor('float32', P3D.forCut(drawn(img, n, n), n), [1, 3, n, n]);
        var got = await s.run(feed), m = P3D.tidy(got[s.outputNames[0]].data, n); await s.release();
        say('  cut out in ' + P3D.sec(performance.now() - t) + ', the object covers ' + (100 * m.share).toFixed(0) + '% of the photo');
        for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
          var u = Math.max(0, Math.min(n - 1.001, (x + 0.5) * n / w - 0.5)), v = Math.max(0, Math.min(n - 1.001, (y + 0.5) * n / h - 0.5)), a = Math.floor(u), c = Math.floor(v), fu = u - a, fv = v - c, o = c * n + a;
          px[4 * (y * w + x) + 3] = 255 * ((m.m[o] * (1 - fu) + m.m[o + 1] * fu) * (1 - fv) + (m.m[o + n] * (1 - fu) + m.m[o + n + 1] * fu) * fv);
        }
      }
      image = P3D.framed(px, w, h, 512); if (!image) throw new Error('No object was found in this photo.');
      seen(); await S.del('run'); say('Object ready'); stop(); show('two', true); await offer(); $('two').scrollIntoView({ behavior: 'smooth' });
    } finally { URL.revokeObjectURL(url); }
  }
  function rest() { return new Promise(function (ok) { setTimeout(ok, 30); }); }   // lets the page draw
  async function offer() {   // how much is still to be downloaded, said before anything starts
    var have = (await S.names()).filter(function (k) { return String(k).indexOf(NET) === 0; }), left = Math.max(0, SIZE - have.filter(function (k) { return String(k).indexOf('#') > 0; }).length * S.PIECE / 1e6), much = left > 60;
    $('size').textContent = (much ? 'Your photo is small and stays on this phone. What is large is the network that builds the shape: about ' + Math.round(left / 10) * 10 + ' MB, downloaded once and then kept here. Use Wi-Fi and not a private tab.' : 'The network is already on this phone, nothing large is downloaded.') +
      (!card ? '' : PHONE ? ' The graphics chip may be quicker, but Safari can close the page there.' : ' If the graphics chip fails, use the processor.');
    var get = much ? 'Get the network (' + Math.round(left / 10) * 10 + ' MB) and build' : 'Build the 3D shape', main = card && !PHONE ? 'go' : 'slow', other = main === 'go' ? 'slow' : 'go';
    show('go', !!card); $(main).textContent = get; $(other).textContent = other === 'go' ? 'Try the graphics chip' : 'Use the processor'; $(main).classList.add('main'); $(other).classList.remove('main'); $(main).style.order = 1; $(other).style.order = 2;
    show('drop', have.length > 0); $('drop').textContent = 'Delete the network from this phone';
  }

  /* ---------- the shape ---------- */
  async function build(fast, from) {
    show('three', false); shape = null; start(from ? 'Going on with the last picture' : 'Getting the plan of the network'); var data = NET + 'triplane_q8.onnx.data', t = performance.now(), fresh = 0, stays = true, end = 0, k, M;
    var net = await S.file(NET + 'triplane_q8.onnx', say), small = await S.file(NET + 'decoder.onnx', say);
    P3D.open(net).weights.forEach(function (w) { if (w.file) end = Math.max(end, w.at + w.size); }); var count = Math.ceil(end / S.PIECE), have = new Set(await S.names());
    for (k = 0; k < count && stays; k++) {
      if (have.has(data + '#' + k)) continue; if (!fresh) say('Downloading ' + P3D.mb(end) + ' MB'); say('Downloading: ' + P3D.mb(k * S.PIECE) + ' of ' + P3D.mb(end) + ' MB', k / count);
      var b = await S.answer(data, S.span(k, end), say); fresh += b.byteLength; stays = await S.put(data + '#' + k, b); b = null;
    }
    say(fresh ? 'Downloaded ' + P3D.mb(fresh) + ' MB in ' + P3D.sec(performance.now() - t) : 'The network was already here'); if (!stays) say('  this browser keeps no large files, so each part is downloaded when it is needed');
    keep('photo3dl-way', fast ? 'fast' : 'slow'); say('Building on the ' + (fast ? 'graphics chip' : 'processor')); t = performance.now();
    if (fast) {
      var ort = await library(FAST);
      M = await P3D.make({ ort: ort, how: [{ name: 'webgpu', storageBufferCacheMode: 'lazyRelease' }], net: net, small: small, read: S.reader(data, end, say), image: image, most: MOST, many: MANY, R: GRID, say: say, from: from, keep: function (k) { return S.put('run', { id: mark(), next: k.next, have: k.have, image: image }); }, ready: function () {
        Promise.resolve(ort.env.webgpu && ort.env.webgpu.device).then(function (d) { if (!d) return; d.addEventListener('uncapturederror', function (e) { say('  graphics error: ' + String(e.error && e.error.message).slice(0, 300)); }); d.lost.then(function (i) { if (busy) say('  graphics chip lost: ' + i.reason + ' ' + String(i.message).slice(0, 200)); }); }, function () {});
      } });
    } else {
      var threads = isolated && kept('photo3dl-one') !== '1' ? Math.min(4, navigator.hardwareConcurrency || 1) : 1, runs = LAB.length ? LAB : [0];
      var work = function (bits, threads) {
        return new Promise(function (ok, no) {
          var w = new Worker('work.js?v=2', { type: 'module' }); function over(f, v) { w.terminate(); f(v); }
          w.onmessage = function (e) { var d = e.data; if (d.M) { say('Highest memory of the calculation: ' + P3D.mb(d.memory) + ' MB, threads ' + threads); over(ok, d.M); } else if (d.bad) over(no, new Error(d.bad)); else say(d.say, d.part); };
          w.onerror = function (e) { over(no, new Error('The worker stopped: ' + (e.message || 'no reason given'))); };
          w.postMessage({ lib: PLAIN, net: net, small: small, data: data, end: end, image: image, id: mark(), most: MOST, many: bits === 88 ? 1 : MANY, R: GRID, threads: threads, bits: bits, from: from });
        });
      };
      for (k = 0; k < runs.length; k++) {
        try { M = await work(runs[k], threads); if (LAB.length) measured(M, runs[k]); }
        catch (e) { if (threads === 1 || runs[k]) throw e; say('  stopped with ' + threads + ' threads: ' + e.message + '. Going on with one'); if (/thread|worker|memory|time|initial|abort|RangeError/i.test(e.message)) keep('photo3dl-one', '1'); else if (/no solid object|download/i.test(e.message)) throw e; from = await S.get('run'); if (from && from.id !== mark()) from = undefined; M = await work(runs[k], 1); }
      }
    }
    say('DONE. ' + (from ? 'The rest of the way took ' : 'From the start of the network to the shape: ') + P3D.sec(performance.now() - t)); await S.del('run'); keep('photo3dl-tries', null); stop(); show('three', true); shape = M; view(M); await offer(); $('three').scrollIntoView({ behavior: 'smooth' });
  }
  var shape = null;
  function measured(M, bits) {   // the three sizes as parts of the longest, beside the true ones
    var l = Z.level(M), b = Z.box(Z.turned(M.V, Z.matrix(l))); function parts(v) { var m = Math.max.apply(null, v); return v.map(function (x) { return (100 * x / m).toFixed(0); }).join(' '); }
    say('  RESULT ' + bits + ' bits' + (thing ? ' ' + thing.name : '') + ': tilt ' + l.tilt.toFixed(1) + (thing ? ' (true ' + thing.tilt.toFixed(1) + ')' : '') + ', width height depth ' + parts([b.width, b.height, b.depth]) + (thing ? ' (true ' + parts(thing.size) + ')' : '') + ', triangles ' + M.T.length / 3);
  }
  async function compare() {
    await import('./lab.js?v=2'); lines = []; t0 = performance.now(); if (!LAB.length) LAB = [88, 8];
    for (var i = 0; i < THINGS.length; i++) { thing = P3DThings(THINGS[i]); await photo(null, thing.picture); await build(false); }
    say('COMPARED');
  }

  /* ---------- the picture of the shape, turned with a finger ---------- */
  var eye = { a: 0.5, b: 0.35, s: 1 }, colours = true, draw = function () {}, gl = null, made = [];
  function view(M) {
    var c = $('view'), i, k, n = M.V.length / 3, Nn = new Float32Array(3 * n), lo = [9, 9, 9], hi = [-9, -9, -9];
    for (i = 0; i < 3 * n; i++) { lo[i % 3] = Math.min(lo[i % 3], M.V[i]); hi[i % 3] = Math.max(hi[i % 3], M.V[i]); }
    for (i = 0; i < M.T.length; i += 3) {
      var p = [0, 1, 2].map(function (q) { var v = 3 * M.T[i + q]; return [M.V[v], M.V[v + 1], M.V[v + 2]]; }), a = [0, 1, 2].map(function (q) { return p[1][q] - p[0][q]; }), b = [0, 1, 2].map(function (q) { return p[2][q] - p[0][q]; });
      var m = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; for (k = 0; k < 9; k++) Nn[3 * M.T[i + Math.floor(k / 3)] + k % 3] += m[k % 3];
    }
    var mid = [0, 1, 2].map(function (q) { return (lo[q] + hi[q]) / 2; }), far = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2 || 1;
    gl = gl || c.getContext('webgl', { antialias: true }); eye = { a: 0.5, b: 0.35, s: 1 }; if (!gl) { draw = function () { byHand(c, M, mid, far); }; draw(); return; }
    gl.getExtension('OES_element_index_uint'); made.forEach(function (x) { if (x instanceof WebGLBuffer) gl.deleteBuffer(x); else gl.deleteProgram(x); }); made = [];
    function store() { var x = gl.createBuffer(); made.push(x); return x; }
    function sh(kind, src) { var s = gl.createShader(kind); gl.shaderSource(s, src); gl.compileShader(s); return s; }
    var g = gl.createProgram(); made.push(g);
    gl.attachShader(g, sh(gl.VERTEX_SHADER, 'attribute vec3 p,n,c;uniform vec3 r,u,e,m;uniform vec2 s;uniform float k;varying vec3 vn,vc;void main(){vec3 q=p-m;gl_Position=vec4(dot(q,r)*s.x,dot(q,u)*s.y,-dot(q,e)*s.y*.2,1.);vn=vec3(dot(n,r),dot(n,u),dot(n,e));vc=mix(vec3(.62,.68,.78),c,k);}'));
    gl.attachShader(g, sh(gl.FRAGMENT_SHADER, 'precision mediump float;varying vec3 vn,vc;void main(){vec3 n=normalize(vn);float l=.35+.75*max(0.,dot(n,normalize(vec3(-.35,.5,.8))));gl_FragColor=vec4(vc*l,1.);}'));
    gl.linkProgram(g); gl.useProgram(g); gl.getAttachedShaders(g).forEach(function (x) { gl.deleteShader(x); });
    [['p', M.V], ['n', Nn], ['c', M.C]].forEach(function (q) { var o = gl.getAttribLocation(g, q[0]); gl.bindBuffer(gl.ARRAY_BUFFER, store()); gl.bufferData(gl.ARRAY_BUFFER, q[1], gl.STATIC_DRAW); gl.enableVertexAttribArray(o); gl.vertexAttribPointer(o, 3, gl.FLOAT, false, 0, 0); });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, store()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, M.T, gl.STATIC_DRAW); gl.enable(gl.DEPTH_TEST);
    function put(x, v) { gl['uniform' + v.length + 'fv'](gl.getUniformLocation(g, x), v); }
    draw = function () {
      var d = Math.min(2, devicePixelRatio || 1), w = Math.round(c.clientWidth * d), h = Math.round(c.clientHeight * d); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      var A = Math.cos(eye.a), B = Math.sin(eye.a), D = Math.cos(eye.b), E = Math.sin(eye.b), z = 0.92 * eye.s / far; gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      put('r', [-B, A, 0]); put('u', [-E * A, -E * B, D]); put('e', [D * A, D * B, E]); put('m', mid); put('s', [z * h / w, z]); put('k', [colours ? 1 : 0]); gl.drawElements(gl.TRIANGLES, M.T.length, gl.UNSIGNED_INT, 0);
    };
    draw();
  }
  function byHand(c, M, mid, far) {   // where the browser has no WebGL: the triangles that face the eye, the farthest first
    var d = Math.min(2, devicePixelRatio || 1), w = c.width = Math.round(c.clientWidth * d), h = c.height = Math.round(c.clientHeight * d), g = c.getContext('2d'); if (!g) return;
    var A = Math.cos(eye.a), B = Math.sin(eye.a), D = Math.cos(eye.b), E = Math.sin(eye.b), z = 0.46 * h * eye.s / far, n = M.V.length / 3, Q = new Float32Array(3 * n), L = [], i, k;
    for (i = 0; i < n; i++) { var x = M.V[3 * i] - mid[0], y = M.V[3 * i + 1] - mid[1], t = M.V[3 * i + 2] - mid[2]; Q[3 * i] = w / 2 + z * (-B * x + A * y); Q[3 * i + 1] = h / 2 - z * (-E * A * x - E * B * y + D * t); Q[3 * i + 2] = z * (D * A * x + D * B * y + E * t); }
    for (i = 0; i < M.T.length; i += 3) {
      var a = 3 * M.T[i], b = 3 * M.T[i + 1], e = 3 * M.T[i + 2], p = [Q[b] - Q[a], Q[a + 1] - Q[b + 1], Q[b + 2] - Q[a + 2]], q = [Q[e] - Q[a], Q[a + 1] - Q[e + 1], Q[e + 2] - Q[a + 2]];
      var N = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]]; if (N[2] <= 0) continue;
      var l = 0.35 + 0.75 * Math.max(0, (-0.348 * N[0] + 0.497 * N[1] + 0.795 * N[2]) / Math.hypot(N[0], N[1], N[2])), C = []; for (k = 0; k < 3; k++) C.push(Math.min(255, Math.round(255 * l * (colours ? (M.C[a + k] + M.C[b + k] + M.C[e + k]) / 3 : [0.62, 0.68, 0.78][k]))));
      L.push([Q[a + 2] + Q[b + 2] + Q[e + 2], a, b, e, 'rgb(' + C.join() + ')']);
    }
    L.sort(function (a, b) { return a[0] - b[0]; }); g.lineWidth = 0.7;
    L.forEach(function (t) { g.beginPath(); g.moveTo(Q[t[1]], Q[t[1] + 1]); g.lineTo(Q[t[2]], Q[t[2] + 1]); g.lineTo(Q[t[3]], Q[t[3] + 1]); g.closePath(); g.fillStyle = g.strokeStyle = t[4]; g.fill(); g.stroke(); });
  }
  var held = new Map(), due = false, anew = false;
  function soon() { if (!due) { due = true; requestAnimationFrame(function () { due = false; if (anew) { anew = false; stand(); } else { draw(); marks(); } }); } }
  $('view').addEventListener('pointerdown', function (e) { held.set(e.pointerId, [e.clientX, e.clientY]); try { this.setPointerCapture(e.pointerId); } catch (x) { /* not needed */ } });
  $('view').addEventListener('pointermove', function (e) {
    var p = held.get(e.pointerId); if (!p) return; var q = [e.clientX, e.clientY];
    if (held.size === 1) { eye.a -= (q[0] - p[0]) * 0.01; eye.b = Math.max(-1.57, Math.min(1.57, eye.b + (q[1] - p[1]) * 0.01)); }
    else { var o = null; held.forEach(function (v, k) { if (k !== e.pointerId) o = v; }); var a = Math.hypot(p[0] - o[0], p[1] - o[1]), b = Math.hypot(q[0] - o[0], q[1] - o[1]); if (a > 5) eye.s = Math.max(0.5, Math.min(6, eye.s * b / a)); }
    held.set(e.pointerId, q); soon();
  });
  ['pointerup', 'pointercancel'].forEach(function (k) { $('view').addEventListener(k, function (e) { held.delete(e.pointerId); }); });
  $('view').addEventListener('wheel', function (e) { e.preventDefault(); eye.s = Math.max(0.5, Math.min(6, eye.s * Math.exp(-e.deltaY * 0.001))); soon(); }, { passive: false });
  addEventListener('resize', soon);

  /* ---------- upright, and its sizes ---------- */
  var Z = globalThis.P3DSize, pose = null, known = null, up = null, sizes = null, byHandSet = false, UNIT = { mm: 1, cm: 10, m: 1000 };
  function hold(M, was) {   // a new shape, or the last one again
    var l = Z.level(M); pose = was ? was.pose : { lean: 0, tilt: l.tilt, turn: l.turn }; known = was ? was.known : null; byHandSet = !!(was && was.hand); shape = M; $('unsure').hidden = byHandSet || l.sure > 1.3;
    if (known) { $('which').value = known.which; $('long').value = known.value; $('unit').value = known.unit; } else $('long').value = '';
    ['tilt', 'lean', 'turn'].forEach(function (k) { $(k).value = pose[k]; }); stand(true); if (!was) keepShape();
  }
  function keepShape() { if (shape) S.put('shape', { V: shape.V, T: shape.T, C: shape.C, pose: pose, known: known, hand: byHandSet }); }
  function stand(first) {   // draws it as the three angles have it; the eye starts where the camera was
    var m = Z.matrix(pose), old = first ? null : eye; up = { V: Z.turned(shape.V, m), T: shape.T, C: shape.C }; sizes = Z.box(up.V); view(up);
    eye = old || { a: Math.atan2(m[3], m[0]) + 0.25, b: Math.max(0.12, Math.min(1.2, pose.tilt * Math.PI / 180)), s: 0.9 }; draw(); tell();
  }
  function scale() { return known && sizes[known.which] ? known.value * UNIT[known.unit] / sizes[known.which] : 0; }   // millimetres for one step of the shape as it was built
  function tell() {
    var k = scale(), top = Math.max(sizes.width, sizes.height, sizes.depth); ['width', 'height', 'depth'].forEach(function (x) { $(x).textContent = k ? Z.text(sizes[x] * k / UNIT[known.unit]) + ' ' + known.unit : Math.round(100 * sizes[x] / top) + '%'; });
    $('hint').textContent = k ? 'The blue side is the ' + known.which + ' you typed, and the other two follow from it.' : 'Shown as parts of the longest side. Choose the side you know, check that it is the blue one, and type its length. Until then a saved STL has 100 mm as its longest side.'; marks();
  }
  function marks() {   // the box round the shape, with the three sizes on it
    var v = $('view'), c = $('marks'), d = Math.min(2, devicePixelRatio || 1), w = c.width = Math.round(v.clientWidth * d), h = c.height = Math.round(v.clientHeight * d), g = c.getContext('2d'); if (!g || !sizes || !w) return;
    var A = Math.cos(eye.a), B = Math.sin(eye.a), D = Math.cos(eye.b), E = Math.sin(eye.b), lo = sizes.lo, hi = sizes.hi, z = 0.46 * h * eye.s / (Math.hypot(sizes.width, sizes.height, sizes.depth) / 2), css = getComputedStyle(document.documentElement), P = [], i, k;
    for (i = 0; i < 8; i++) { var q = [0, 1, 2].map(function (k) { return (i >> k & 1 ? 1 : -1) * (hi[k] - lo[k]) / 2; }); P.push([w / 2 + z * (-B * q[0] + A * q[1]), h / 2 - z * (-E * A * q[0] - E * B * q[1] + D * q[2])]); }
    g.lineWidth = d; g.strokeStyle = css.getPropertyValue('--line'); for (i = 0; i < 8; i++) for (k = 0; k < 3; k++) if (!(i >> k & 1)) { g.beginPath(); g.moveTo(P[i][0], P[i][1]); g.lineTo(P[i | 1 << k][0], P[i | 1 << k][1]); g.stroke(); }
    g.font = '600 ' + 13 * d + 'px -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    ['depth', 'width', 'height'].forEach(function (x, k) {   // on the side nearest to the edge of the picture: the lowest for width and depth, the leftmost for height
      var best = null; for (var i = 0; i < 8; i++) if (!(i >> k & 1)) { var a = P[i], b = P[i | 1 << k], v = k < 2 ? a[1] + b[1] : -a[0] - b[0]; if (!best || v > best[2]) best = [a, b, v]; }
      if (Math.hypot(best[0][0] - best[1][0], best[0][1] - best[1][1]) < 14 * d) return;
      var mine = x === $('which').value; g.strokeStyle = css.getPropertyValue(mine ? '--accent' : '--muted'); g.lineWidth = (mine ? 3 : 1.5) * d; g.beginPath(); g.moveTo(best[0][0], best[0][1]); g.lineTo(best[1][0], best[1][1]); g.stroke();
      var t = x + ' ' + $(x).textContent, tw = g.measureText(t).width / 2 + 5 * d, mx = Math.max(tw, Math.min(w - tw, (best[0][0] + best[1][0]) / 2)), my = Math.max(11 * d, Math.min(h - 11 * d, (best[0][1] + best[1][1]) / 2));
      g.fillStyle = css.getPropertyValue('--panel'); g.fillRect(mx - tw, my - 10 * d, 2 * tw, 20 * d); g.fillStyle = css.getPropertyValue(mine ? '--accent' : '--text'); g.fillText(t, mx, my);
    });
  }
  ['which', 'long', 'unit'].forEach(function (k) { $(k).addEventListener(k === 'long' ? 'input' : 'change', function () { var v = Z.number($('long').value); known = v ? { which: $('which').value, value: v, unit: $('unit').value } : null; tell(); }); $(k).addEventListener('change', keepShape); });
  ['tilt', 'lean', 'turn'].forEach(function (k) { $(k).addEventListener('input', function () { pose[k] = +this.value; byHandSet = true; $('unsure').hidden = true; anew = true; soon(); }); $(k).addEventListener('change', keepShape); });
  $('auto').addEventListener('click', function () { byHandSet = false; var l = Z.level(shape, 0); pose = { lean: 0, tilt: l.tilt, turn: l.turn }; ['tilt', 'lean', 'turn'].forEach(function (k) { $(k).value = pose[k]; }); $('unsure').hidden = l.sure > 1.3; stand(true); keepShape(); });
  S.get('shape').then(function (o) { if (!o || busy || shape || image || !o.V || !o.T || !o.C || !o.pose || !o.V.length || !o.T.length) return; show('three', true); try { hold({ V: o.V, T: o.T, C: o.C }, o); } catch (e) { shape = null; show('three', false); S.put('shape', null); } });

  /* The last shape goes away when it is no longer wanted; one tap brings it back as long as the page is open. The downloaded network stays. */
  var gone = null;
  $('away').addEventListener('click', function () { if (!shape || busy) return; gone = { V: shape.V, T: shape.T, C: shape.C, pose: pose, known: known, hand: byHandSet }; shape = null; S.put('shape', null); S.del('run'); show('three', false); show('gone', true); });
  $('back').addEventListener('click', function () { if (!gone || busy) return; show('gone', false); show('three', true); hold({ V: gone.V, T: gone.T, C: gone.C }, gone); keepShape(); gone = null; });

  /* ---------- the buttons ---------- */
  $('file').addEventListener('change', function () { var f = this.files[0]; this.value = ''; if (f && !busy) photo(f).catch(stop); });
  $('go').addEventListener('click', function () { if (!busy && image) build(true).catch(stop); });
  $('slow').addEventListener('click', function () { if (!busy && image) build(false).catch(stop); });
  $('plain').addEventListener('click', function () { colours = !colours; this.textContent = colours ? 'Without colours' : 'With colours'; draw(); });
  $('save').addEventListener('click', function () { if (!shape) return; var a = document.createElement('a'), u = URL.createObjectURL(new Blob([P3D.stl({ V: up.V.map(function (v) { return v * (scale() || 100 / Math.max(sizes.width, sizes.height, sizes.depth)); }), T: up.T })], { type: 'model/stl' })); a.href = u; a.download = 'photo-shape.stl'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 60000); });
  $('copy').addEventListener('click', function () {
    var b = this, box = $('log'); function said(t) { b.textContent = t; setTimeout(function () { b.textContent = 'Copy the report'; }, 2000); }
    function pick() { box.focus(); box.setSelectionRange(0, box.value.length); said('Selected, now tap Copy'); }
    if (navigator.clipboard) navigator.clipboard.writeText(box.value).then(function () { said('Copied'); }, pick); else pick();
  });
  $('drop').addEventListener('click', function () { if (busy) return; S.clear().then(function () { keepShape(); $('drop').textContent = 'Deleted'; setTimeout(function () { offer(); }, 1500); }); });
  addEventListener('unhandledrejection', function (e) { say('  error: ' + String(e.reason && e.reason.message || e.reason).slice(0, 300)); });
  addEventListener('pagehide', function () { if (busy) { say('  page left'); keep('photo3dl-left', '1'); } });   // left by hand: a page closed by the phone gets no such word
  addEventListener('pageshow', function (e) { if (e.persisted) keep('photo3dl-left', null); });

  settle(function () {
  if (THINGS.length) { compare().catch(stop); return; }
  /* A try that never reached its end: say where it was, and whether the page was left, put away or closed by the phone. */
  var was = kept('photo3dl-at'), old = kept('photo3dl-log'), left = kept('photo3dl-left'), away = kept('photo3dl-hidden'), fast = kept('photo3dl-way') === 'fast'; ['at', 'left', 'hidden'].forEach(function (k) { keep('photo3dl-' + k, null); });
  if (old) $('log').value = old;
  if (!was) S.del('run');
  if (was) {
    if (!left) { $('log').value += '\nCLOSED by the phone at: ' + was + (away ? ' (while in the background)' : ''); keep('photo3dl-log', $('log').value); }
    var text = left ? 'The page was left at "' + was + '".' : 'The phone closed the page at "' + was + '"' + (away ? ' while it was in the background.' : ', most likely because memory ran out.');
    show('last', true); $('lastText').textContent = text;
    S.get('run').then(function (run) {
      if (!run || !run.next || busy || image) { $('lastText').textContent = text + ' What was downloaded is kept. Please choose the photo again.'; return; }
      $('lastText').textContent = text + ' The parts that were finished are kept, so it can go on from there.'; show('on', true);
      function on() { if (busy) return; image = run.image; seen(); show('last', false); show('two', true); lines = $('log').value.split('\n'); device().then(function () { return build(false, run); }).catch(stop); }
      $('on').addEventListener('click', on);
      if (!left && !away) {   // goes on by itself, twice at most without getting further, and then with one thread
        var tries = (kept('photo3dl-tries') || '').split(':'), same = +tries[0] === run.next ? +tries[1] + 1 : 1; keep('photo3dl-tries', run.next + ':' + same); if (same > 1) keep('photo3dl-one', '1'); if (same < 3) setTimeout(on, 1500);
      }
    });
  }
  });
  S.names().then(function (k) { if (k.some(function (x) { return String(x).indexOf(NET) === 0; })) { show('drop', true); $('drop').textContent = 'Delete the network from this phone'; } });
})();
