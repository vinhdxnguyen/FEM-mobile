/* Photo to 3D, the page: takes a photo, cuts the object out, downloads the network in pieces that stay on the device, builds the shape and shows it.
   Every step is written to a report that outlives the page, so a try that ends with the page being closed by the phone still says where it was. */
(function () {
  'use strict';
  var LIB = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/', PLAIN = LIB + 'ort.wasm.min.mjs', FAST = LIB + 'ort.webgpu.min.mjs';   // the first runs on the processor only and is the steadier one on a phone
  var CUT = 'https://huggingface.co/edgetools/u2netp/resolve/25dee37ab19c5b6ad64ba6578eba63f1ae07720c/u2netp.onnx';
  var NET = 'https://huggingface.co/cgb/triposr-onnx-webgpu/resolve/6f63d20348a169e9a2f04bdd8c520816dd3200e0/';
  var GRID = 96, MOST = 16e6, MANY = 32, SIZE = 490, S = globalThis.P3DStore, Z = globalThis.P3DSize;
  function $(id) { return document.getElementById(id); }
  function show(id, on) { $(id).hidden = !on; }

  var PHONE = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);   // there the graphics chip's way has a known fault, so the processor comes first
  var LAB = (/[?&]bits=([\d.,]+)/.exec(location.search) || ['', ''])[1].split(',').filter(Boolean).map(Number);
  var THINGS = (/[?&]things=([a-z,@\/\d.-]+)/.exec(location.search) || ['', ''])[1].split(',').filter(Boolean), thing = null;   // drawn things of known size to try it on, with no photo at all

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
  var Shape = P3DShape({ store: S, say: say, busy: function () { return busy; }, away: function () { S.del('run'); }, cut: other, views: new URL('views.js?v=1', location.href).href });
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
  var image = null, first = null;   // the picture for the network, and the outline of the thing in the first photo
  function drawn(img, w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; var g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, w, h); return g.getImageData(0, 0, w, h).data; }
  function seen() {
    var g = $('seen').getContext('2d'), d = g.createImageData(512, 512); for (var i = 0; i < 512 * 512; i++) { d.data[4 * i] = 255 * image[i]; d.data[4 * i + 1] = 255 * image[512 * 512 + i]; d.data[4 * i + 2] = 255 * image[2 * 512 * 512 + i]; d.data[4 * i + 3] = 255; }
    g.putImageData(d, 0, 0);
  }
  function mark() { var h = 7; for (var i = 0; i < image.length; i += 97) h = (h * 31 + Math.round(image[i] * 255)) % 1000003; return h; }   // tells one picture from another
  /* Opens a photo and cuts the thing out of it: { px, w, h, lens }, its dots with how solid each is, and what the phone wrote about its lens and how it was held. */
  async function opened(f, picture) {
    var url = f ? URL.createObjectURL(f) : '', img = picture || new Image(), lens = { mm: picture ? picture.mm : 0, up: undefined };
    try {
      if (!picture) { lens = P3DViews.lens(await f.slice(0, 262144).arrayBuffer()); await new Promise(function (ok, no) { img.onload = ok; img.onerror = function () { no(new Error('This photo could not be opened.')); }; img.src = url; }); }
      var W = img.naturalWidth || img.width, H = img.naturalHeight || img.height, k = Math.min(1, 1024 / Math.max(W, H)), w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k)), px = drawn(img, w, h), clear = 0, i, n = 320;
      say('Photo ' + W + ' x ' + H + (lens.mm ? ', lens ' + lens.mm.toFixed(0) + ' mm' : ', lens not told') + (lens.up === undefined ? ', height not told' : ', looking down by ' + lens.up.toFixed(0) + ' degrees')); for (i = 3; i < px.length; i += 4) if (px[i] < 20) clear++;
      if (!plain) await device();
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
      return { px: px, w: w, h: h, lens: lens };
    } finally { URL.revokeObjectURL(url); }
  }
  /* The same for a second photo, while the shape stays on the screen. */
  async function other(f, picture, told) {
    if (busy) throw new Error('Something else is still being done.'); busy = true; $('pick').classList.add('off'); $('file').disabled = $('go').disabled = $('slow').disabled = $('drop').disabled = true; awake(true);
    try { var c = await opened(f, picture), A = new Float32Array(c.w * c.h); for (var i = 0; i < A.length; i++) A[i] = c.px[4 * i + 3] / 255; return { A: A, w: c.w, h: c.h, lens: c.lens }; } finally { stop(); }
  }
  async function photo(f, picture) {
    show('last', false); show('two', false); Shape.hide(); image = first = null; keep('photo3dl-tries', null); keep('photo3dl-one', null); if (!picture) { lines = []; t0 = performance.now(); } start(picture ? 'Drawing the ' + thing.name : 'Opening the photo');
    var c = await opened(f, picture), A = new Float32Array(c.w * c.h); image = P3D.framed(c.px, c.w, c.h, 512); if (!image) throw new Error('No object was found in this photo.');
    for (var i = 0; i < A.length; i++) A[i] = c.px[4 * i + 3] / 255; first = Shape.outline({ A: A, w: c.w, h: c.h, lens: c.lens });
    seen(); await S.del('run'); say('Object ready'); stop(); show('two', true); await offer(); $('two').scrollIntoView({ behavior: 'smooth' });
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
    Shape.hide(); start(from ? 'Going on with the last picture' : 'Getting the plan of the network'); var data = NET + 'triplane_q8.onnx.data', t = performance.now(), fresh = 0, stays = true, end = 0, k, M;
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
      M = await P3D.make({ ort: ort, how: [{ name: 'webgpu', storageBufferCacheMode: 'lazyRelease' }], net: net, small: small, read: S.reader(data, end, say), image: image, most: MOST, many: MANY, R: GRID, say: say, from: from, keep: function (k) { return S.put('run', { id: mark(), next: k.next, have: k.have, image: image, first: first }); }, ready: function () {
        Promise.resolve(ort.env.webgpu && ort.env.webgpu.device).then(function (d) { if (!d) return; d.addEventListener('uncapturederror', function (e) { say('  graphics error: ' + String(e.error && e.error.message).slice(0, 300)); }); d.lost.then(function (i) { if (busy) say('  graphics chip lost: ' + i.reason + ' ' + String(i.message).slice(0, 200)); }); }, function () {});
      } });
    } else {
      var threads = isolated && kept('photo3dl-one') !== '1' ? Math.min(4, navigator.hardwareConcurrency || 1) : 1, runs = LAB.length ? LAB : [0];
      var work = function (bits, threads) {
        return new Promise(function (ok, no) {
          var w = new Worker('work.js?v=6', { type: 'module' }); function over(f, v) { w.terminate(); f(v); }
          w.onmessage = function (e) { var d = e.data; if (d.M) { say('Highest memory of the calculation: ' + P3D.mb(d.memory) + ' MB, threads ' + threads); over(ok, d.M); } else if (d.bad) over(no, new Error(d.bad)); else say(d.say, d.part); };
          w.onerror = function (e) { over(no, new Error('The worker stopped: ' + (e.message || 'no reason given'))); };
          w.postMessage({ lib: PLAIN, net: net, small: small, data: data, end: end, image: image, id: mark(), most: MOST, many: bits === 88 ? 1 : MANY, R: GRID, threads: threads, bits: bits, from: from, first: first });
        });
      };
      for (k = 0; k < runs.length; k++) {
        try { M = await work(runs[k], threads); if (LAB.length) { if (thing && /[?&]shown/.test(location.search)) shown.push({ name: thing.name, M: { V: M.V, T: M.T } }); measured(M, runs[k]); if (thing && thing.round) rounded(M); } }
        catch (e) { if (threads === 1 || runs[k]) throw e; say('  stopped with ' + threads + ' threads: ' + e.message + '. Going on with one'); if (/thread|worker|memory|time|initial|abort|RangeError/i.test(e.message)) keep('photo3dl-one', '1'); else if (/no solid object|download/i.test(e.message)) throw e; from = await S.get('run'); if (from && from.id !== mark()) from = undefined; M = await work(runs[k], 1); }
      }
    }
    say('DONE. ' + (from ? 'The rest of the way took ' : 'From the start of the network to the shape: ') + P3D.sec(performance.now() - t)); await S.del('run'); keep('photo3dl-tries', null); stop(); Shape.hold(M, null, THINGS.length > 0, first); await offer(); $('three').scrollIntoView({ behavior: 'smooth' });
  }
  var shown = [];
  function measured(M, bits) {   // the three sizes as parts of the longest, beside the true ones
    var l = Z.level(M), b = Z.box(Z.turned(M.V, Z.matrix(l))); function parts(v) { var m = Math.max.apply(null, v); return v.map(function (x) { return (100 * x / m).toFixed(0); }).join(' '); }
    say('  RESULT ' + bits + ' bits' + (thing ? ' ' + thing.name : '') + ': tilt ' + l.tilt.toFixed(1) + (thing ? ' (true ' + thing.tilt.toFixed(1) + ')' : '') + ', width height depth ' + parts([b.width, b.height, b.depth]) + (thing ? ' (true ' + parts(thing.size) + ')' : '') + ', triangles ' + M.T.length / 3);
  }
  function rounded(M) {   // a round thing made round: its radius beside the true one, both as parts of the height
    var l = Z.level(M), t = performance.now(), c = P3DRound.core({ V: Z.turned(M.V, Z.matrix(l)), T: M.T, C: M.C }, 2, 'both', 0), ms = performance.now() - t, o = thing.round; if (!c) { say('  RESULT round: nothing found'); return; }
    var n = c.z.length - 1, h = c.z[n] - c.z[0], a = 0, b = 0, off = 0, i, q; for (i = 0; i <= n; i++) { q = o.R(-o.H + 2 * o.H * i / n) / o.H / 2; a += c.r[i] / h; b += q; } for (i = 0; i <= n; i++) { q = o.R(-o.H + 2 * o.H * i / n) / o.H / 2; off += Math.abs(c.r[i] / h / (a / b) - q) / (b / (n + 1)) / (n + 1); }
    say('  RESULT round ' + thing.name + ': width for its height ' + (100 * a / b - 100).toFixed(1) + '% off, outline ' + (100 * off).toFixed(1) + '% off, wall ' + (100 * c.wall / c.wide).toFixed(1) + '% (true ' + (100 * o.wall / 2 / Math.max(o.R(-o.H), o.R(0), o.R(o.H))).toFixed(1) + '%), ends ' + c.ends + ', handle ' + (c.grip ? 'yes' : 'no') + ', not round ' + c.off.toFixed(3) + ', oval ' + c.oval.toFixed(2) + ', ' + ms.toFixed(0) + ' ms');
  }
  async function sided() {   // the same thing from its side, and what that does to the sizes
    var v = thing.view, q = P3DThings(thing.name.split('@')[0] + '@' + [v[0] + 90, v[1], v[2]].join('/')); function parts(v) { var m = Math.max.apply(null, v); return v.map(function (x) { return (100 * x / m).toFixed(1); }).join(' '); }
    var a = Shape.sizes(), t = performance.now(), r = await Shape.second(null, q.picture), b = Shape.sizes(); if (!r) { say('  RESULT side ' + thing.name + ': none'); return; }
    say('  RESULT side ' + thing.name + ': width height depth ' + parts([a.width, a.height, a.depth]) + ' > ' + parts([b.width, b.height, b.depth]) + ' (true ' + parts(thing.size) + ', perhaps turned), rims off ' + (100 * r.off).toFixed(2) + '%, ' + P3D.sec(performance.now() - t));
  }
  async function compare() {
    await import('./lab.js?v=6'); lines = []; t0 = performance.now(); if (!LAB.length) LAB = [88, 8];
    for (var i = 0; i < THINGS.length; i++) { thing = P3DThings(THINGS[i]); await photo(null, thing.picture); await build(false); if (/[?&]side/.test(location.search)) await sided(); }
    if (shown.length) say('  RESULT shown: ' + P3DShown(shown) + ' bytes');
    say('COMPARED');
  }

  /* ---------- the buttons ---------- */
  $('file').addEventListener('change', function () { var f = this.files[0]; this.value = ''; if (f && !busy) photo(f).catch(stop); });
  $('go').addEventListener('click', function () { if (!busy && image) build(true).catch(stop); });
  $('slow').addEventListener('click', function () { if (!busy && image) build(false).catch(stop); });
  $('copy').addEventListener('click', function () {
    var b = this, box = $('log'); function said(t) { b.textContent = t; setTimeout(function () { b.textContent = 'Copy the report'; }, 2000); }
    function pick() { box.focus(); box.setSelectionRange(0, box.value.length); said('Selected, now tap Copy'); }
    if (navigator.clipboard) navigator.clipboard.writeText(box.value).then(function () { said('Copied'); }, pick); else pick();
  });
  $('drop').addEventListener('click', function () { if (busy) return; S.get('shape').then(function (o) { return S.clear().then(function () { return o && S.put('shape', o); }); }).then(function () { $('drop').textContent = 'Deleted'; setTimeout(function () { offer(); }, 1500); }); });
  addEventListener('unhandledrejection', function (e) { say('  error: ' + String(e.reason && e.reason.message || e.reason).slice(0, 300)); });
  addEventListener('pagehide', function () { if (busy) { say('  page left'); keep('photo3dl-left', '1'); } });   // left by hand: a page closed by the phone gets no such word
  addEventListener('pageshow', function (e) { if (e.persisted) keep('photo3dl-left', null); });

  settle(function () {
  if (THINGS.length) { compare().catch(stop); return; }
  Shape.again(function () { return !busy && !image; });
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
      function on() { if (busy) return; image = run.image; first = run.first || null; seen(); show('last', false); show('two', true); lines = $('log').value.split('\n'); device().then(function () { return build(false, run); }).catch(stop); }
      $('on').addEventListener('click', on);
      if (!left && !away) {   // goes on by itself, twice at most without getting further, and then with one thread
        var tries = (kept('photo3dl-tries') || '').split(':'), same = +tries[0] === run.next ? +tries[1] + 1 : 1; keep('photo3dl-tries', run.next + ':' + same); if (same > 1) keep('photo3dl-one', '1'); if (same < 3) setTimeout(on, 1500);
      }
    });
  }
  });
  S.names().then(function (k) { if (k.some(function (x) { return String(x).indexOf(NET) === 0; })) { show('drop', true); $('drop').textContent = 'Delete the network from this phone'; } });
})();
