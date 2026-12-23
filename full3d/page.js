/* Full 3D object, a page of its own beside the app: it takes the object that Photo cut out, gets the network, which stays on the device, builds the shape and shows it with its sliders.
   A page of its own, because it may use several processor threads here (see sw.js), and because the app's own memory is free meanwhile.
   The calculation, the view and the sliders are the files of ../photo3d, used as they are. ../photo3d/light/page.js does the same as a test page. */
(function () {
  'use strict';
  var LIB = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/', PLAIN = LIB + 'ort.wasm.min.mjs', FAST = LIB + 'ort.webgpu.min.mjs';
  var NET = 'https://huggingface.co/cgb/triposr-onnx-webgpu/resolve/6f63d20348a169e9a2f04bdd8c520816dd3200e0/';   // these addresses are also the names under which the network is kept
  var GRID = 96, MOST = 16e6, MANY = 32, SIZE = 490, S = globalThis.P3DStore, K = globalThis.FEMKept;
  function $(id) { return document.getElementById(id); }
  function show(id, on) { $(id).hidden = !on; }
  var PHONE = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);   // there the graphics chip's way has a known fault, so only the processor is offered
  var HOME = navigator.standalone === true || !!(globalThis.matchMedia && matchMedia('(display-mode: standalone)').matches);   // opened from the Home Screen
  var OPEN = /^#(open|mesh)$/.test(location.hash), ON = location.hash === '#mesh';   // from Open or Mesh in the app: the kept shape, even when a photo is waiting

  function keep(k, v) { try { if (v === null) localStorage.removeItem('femmobile.full.' + k); else localStorage.setItem('femmobile.full.' + k, v); } catch (e) { /* a private tab may refuse */ } }
  function kept(k) { try { return localStorage.getItem('femmobile.full.' + k); } catch (e) { return null; } }

  /* Several processor threads need two headers that only the helper of this folder can add. The app starts it beforehand; without that the first visit loads the page once more. */
  var isolated = globalThis.crossOriginIsolated === true;
  function settle(begin) {
    var again = true; try { again = !!sessionStorage.getItem('femmobile.full.again'); } catch (e) { /* then without */ }
    if (isolated || !navigator.serviceWorker) { begin(); return; }
    var late = setTimeout(function () { late = 0; begin(); }, 5000);
    navigator.serviceWorker.register('sw.js').then(function () { return navigator.serviceWorker.ready; }).then(function () {
      if (!late) return; if (!again) sessionStorage.setItem('femmobile.full.again', '1'); clearTimeout(late); late = 0; if (again) begin(); else location.reload();
    }).catch(function () { if (late) { clearTimeout(late); late = 0; begin(); } });
  }

  /* ---------- the report and the busy line ---------- */
  var how = '', lines = [], t0 = performance.now(), busy = false, lock = null;
  function say(text, part) {
    var step = text.trim(); if (busy && !/^ /.test(text)) { $('stage').textContent = step; keep('at', step); if (image) keep('of', String(mark())); if (part === undefined) $('bar').removeAttribute('value'); }
    if (busy && part !== undefined) $('bar').value = part;
    if (part !== undefined && !/^ |^Part/.test(text)) return;   // progress of one step is shown, not written down
    lines.push(((performance.now() - t0) / 1000).toFixed(1).padStart(6) + ' s  ' + text); $('log').value = lines.join('\n'); $('log').scrollTop = 1e6; keep('log', lines.join('\n'));
  }
  function awake(on) { if (on && navigator.wakeLock) navigator.wakeLock.request('screen').then(function (l) { if (busy) lock = l; else l.release(); }, function () {}); else if (!on && lock) { lock.release(); lock = null; } }
  function start(text) { busy = true; ['last', 'two', 'fail', 'none', 'gone', 'foot', 'unkept'].forEach(function (k) { show(k, false); }); show('busy', true); keep('left', null); say(text); awake(true); }
  function ended() { busy = false; show('busy', false); keep('at', null); keep('tries', null); awake(false); quit(); }
  function stopped(err) {
    ended(); var why = String(err && err.message || err).slice(0, 600), empty = /no solid object|not usable/i.test(why); say('STOPPED: ' + why);
    $('bad').textContent = why.slice(0, 200);
    $('badHelp').textContent = empty ? 'Try another photo, or correct the outline first.' : /download|fetch|import|network error/i.test(why) ? 'Check the connection and try again. What was downloaded is kept.' : 'Close other apps and tabs and try again. About this step, below, holds a report to copy.';
    show('fail', true); if (!image) return; show('two', true);
    (empty ? K.del('run') : waiting()).then(function () { if (half) { $('lastText').textContent = 'The parts that were finished are kept, so it can go on from there.'; show('last', true); } offer(); });
  }
  /* A calculation runs in one tab only, and ends with its page: leaving the page gives everything back at once. */
  var worker = null, unlock = null;
  function quit() { if (worker) worker.terminate(); worker = null; if (unlock) unlock(); unlock = null; }
  function alone() {
    return !navigator.locks ? Promise.resolve() : new Promise(function (ok, no) {
      navigator.locks.request('femmobile-full3d', { ifAvailable: true }, function (l) { if (!l) { no(new Error('A full 3D object is being built in another tab of this app already.')); return null; } return new Promise(function (free) { unlock = free; ok(); }); }).catch(ok);
    });
  }
  async function elsewhere() { try { return navigator.locks ? (await navigator.locks.query()).held.some(function (l) { return l.name === 'femmobile-full3d'; }) : false; } catch (e) { return false; } }
  document.addEventListener('visibilitychange', function () { if (!busy) return; keep('hidden', document.hidden ? '1' : null); if (!document.hidden) awake(true); });
  addEventListener('pagehide', function () { if (busy) keep('left', '1'); quit(); });   // left by hand: a page that the phone closes gets no such word
  addEventListener('pageshow', function (e) { if (e.persisted) location.reload(); });
  addEventListener('unhandledrejection', function (e) { say('  error: ' + String(e.reason && e.reason.message || e.reason).slice(0, 300)); });

  /* ---------- the shape, kept in the app's own store ---------- */
  var writing = Promise.resolve(true);
  function sizes() { return { width: $('width').textContent, height: $('height').textContent, depth: $('depth').textContent }; }
  /* the shape for the mesher of the app, as keep.js tells it */
  function solid() {
    var M = Shape.mesh(), i, V; if (!M) return null; V = new Float32Array(M.V.length); for (i = 0; i < V.length; i += 3) { V[i] = M.V[i + 1]; V[i + 1] = -M.V[i]; V[i + 2] = M.V[i + 2]; } return { V: V, T: Uint32Array.from(M.T), mm: M.mm };
  }
  var Shape = P3DShape({
    say: say, busy: function () { return busy; }, away: function () { show('unkept', false); },
    store: {
      get: function (k) { return K.get(k); },
      put: function (k, v) {
        if (k !== 'shape' || v) { var about = k === 'shape' ? sizes() : null, M = about ? solid() : null; if (M && M.mm) show('ask', false); writing = (about ? K.all({ shape: v, about: about, mesh: M }) : K.put(k, v)).then(function (ok) { show('unkept', !ok && Shape.has()); return !!ok; }); return writing; }
        return K.all({ shape: null, about: null, mesh: null });   // taken away; its Undo writes it again
      }
    }
  });
  $('three').querySelector('h2').textContent = 'The shape';

  /* ---------- the object ---------- */
  var image = null, made = 0, card = null, half = null;
  function seen() {
    var g = $('seen').getContext('2d'), n = 512 * 512, d = g.createImageData(512, 512), i; for (i = 0; i < n; i++) { d.data[4 * i] = 255 * image[i]; d.data[4 * i + 1] = 255 * image[n + i]; d.data[4 * i + 2] = 255 * image[2 * n + i]; d.data[4 * i + 3] = 255; }
    g.putImageData(d, 0, 0);
  }
  function mark() { var h = 7; for (var i = 0; i < image.length; i += 97) h = (h * 31 + Math.round(image[i] * 255)) % 1000003; return h; }   // tells one picture from another
  async function here() { var k = (await S.names()).filter(function (x) { return String(x).indexOf(NET) === 0; }); return { any: k.length > 0, left: Math.max(0, SIZE - k.filter(function (x) { return String(x).indexOf('#') > 0; }).length * S.PIECE / 1e6) }; }
  var main = 'slow';
  async function offer() {   // how much is still to be downloaded, said before anything starts
    var h = await here(), much = h.left > 8, mb = Math.max(10, Math.round(h.left / 10) * 10);
    $('size').textContent = much ? 'Your photo is small and stays on this device. What is large is the neural network that builds the shape: about ' + mb + ' MB, downloaded once and then kept here. Use Wi-Fi and not a private tab.' +
      (HOME ? ' The app on the Home Screen keeps its own files, so it may need this download even if you have the neural network in Safari already.' : PHONE ? ' Safari may clear it when this site is not opened for a week.' : '') : 'The neural network is already on this device, so nothing large is downloaded.';
    main = card && !PHONE ? 'fast' : 'slow'; $('go').textContent = much ? 'Download ' + mb + ' MB and build' : 'Build the 3D shape'; show('other', card && !PHONE); $('other').textContent = 'Use the processor instead'; show('on', !!half); $('on').textContent = much ? 'Download ' + mb + ' MB and go on' : 'Go on from there';
    show('over', await K.has('shape')); dropper(h.any);
  }
  async function waiting() { half = await K.get('run'); if (half && (!half.next || half.id !== mark())) { half = null; K.del('run'); } }   // what was finished of this very picture
  function dropper(any) { show('drop', any); $('drop').textContent = 'Delete the neural network from this device'; sure = false; }

  /* ---------- the shape is built ---------- */
  var starting = false;
  async function build(fast, from) {
    if (starting || busy) return; starting = true;
    try { await alone(); } catch (e) { $('bad').textContent = e.message; $('badHelp').textContent = 'Go on there, or close that tab first.'; show('fail', true); return; } finally { starting = false; }
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () { /* it is kept as long as the browser likes */ }); } catch (e) { /* as above */ }
    Shape.hide(); if (!from) { lines = []; t0 = performance.now(); } start(from ? 'Going on where it was' : 'Getting the neural network');
    say('  ' + navigator.userAgent); say('  processor cores ' + (navigator.hardwareConcurrency || '?') + ', several at once ' + (isolated ? 'allowed' : 'not allowed')); if (how) say('  the object was found by ' + how);
    var data = NET + 'triplane_q8.onnx.data', fresh = 0, stays = true, end = 0, k, M, t = performance.now();
    var net = await S.file(NET + 'triplane_q8.onnx', say), small = await S.file(NET + 'decoder.onnx', say);
    P3D.open(net).weights.forEach(function (w) { if (w.file) end = Math.max(end, w.at + w.size); }); var count = Math.ceil(end / S.PIECE), have = new Set(await S.names());
    for (k = 0; k < count && stays; k++) {
      if (have.has(data + '#' + k)) continue; $('doing').textContent = 'Getting the neural network'; say('Downloading: ' + P3D.mb(k * S.PIECE) + ' of ' + P3D.mb(end) + ' MB', k / count);
      var b = await S.answer(data, S.span(k, end), say); fresh += b.byteLength; stays = await S.put(data + '#' + k, b); b = null;
    }
    $('doing').textContent = 'Building the 3D shape'; if (fresh) say('  downloaded ' + P3D.mb(fresh) + ' MB in ' + P3D.sec(performance.now() - t)); if (!stays) say('  this browser keeps no large files, so each part is downloaded when it is needed');
    keep('way', fast ? 'fast' : 'slow'); say('Starting on the ' + (fast ? 'graphics chip' : 'processor')); t = performance.now();
    if (fast) {
      say('Loading the library'); var ort = await import(FAST); ort.env.logLevel = 'error'; ort.env.wasm.numThreads = 1;
      M = await P3D.make({ ort: ort, how: [{ name: 'webgpu', storageBufferCacheMode: 'lazyRelease' }], net: net, small: small, read: S.reader(data, end, say), image: image, most: MOST, many: MANY, R: GRID, say: say, from: from, keep: function (s) { return K.put('run', { id: mark(), next: s.next, have: s.have, image: image }); } });
    } else {
      var threads = isolated && kept('one') !== '1' ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
      var work = function (threads) {
        return new Promise(function (ok, no) {
          var w = worker = new Worker('work.js', { type: 'module' }); function over(f, v) { w.terminate(); f(v); }
          w.onmessage = function (e) { var d = e.data; if (d.M) { say('  highest memory of the calculation ' + P3D.mb(d.memory) + ' MB, threads ' + threads); over(ok, d.M); } else if (d.bad) over(no, new Error(d.bad)); else say(d.say, d.part); };
          w.onerror = function (e) { over(no, new Error('The worker stopped: ' + (e.message || 'no reason given'))); };
          w.postMessage({ lib: PLAIN, net: net, small: small, data: data, end: end, image: image, id: mark(), most: MOST, many: MANY, R: GRID, threads: threads, bits: 0, from: from });
        });
      };
      try { M = await work(threads); } catch (e) {   // several threads are the quicker way, one is the surer one
        if (threads === 1 || /no solid object|download/i.test(e.message)) throw e;
        say('  stopped with ' + threads + ' threads: ' + e.message + '. Going on with one'); if (/thread|worker|memory|time|initial|abort|RangeError/i.test(e.message)) keep('one', '1');
        from = await K.get('run'); if (from && from.id !== mark()) from = undefined; M = await work(1);
      }
    }
    ended(); keep('one', null); say('Shape ready after ' + P3D.sec(performance.now() - t)); Shape.hold(M); show('foot', true); dropper(true);
    if (await writing) { image = null; var now = await K.get('photo'); if (now && now.made === made) await K.del('photo'); await K.del('run'); }   // they wait until the shape is safely kept
    var h2 = $('three').querySelector('h2'); h2.tabIndex = -1; h2.focus({ preventScroll: true }); $('three').scrollIntoView({ behavior: 'smooth' });
  }

  /* ---------- the buttons ---------- */
  function leave() {   // back to the app as it was, when it is the page before this one
    if (away) return; away = true; setTimeout(function () { away = false; }, 3000);
    var own = document.referrer && document.referrer.split(/[?#]/)[0].replace(/index\.html$/, '') === new URL('../', location.href).href, up = function () { location.href = '../'; };
    Promise.race([writing, new Promise(function (ok) { setTimeout(ok, 1000); })]).then(function () { if (own && history.length > 1) { history.back(); setTimeout(up, 1500); } else up(); });   // the last change is written down first
  }
  var sure = false, away = false;
  $('back1').addEventListener('click', leave); $('done').addEventListener('click', leave);
  function to(way) { way.at = Date.now(); Promise.race([K.put('go', way), new Promise(function (ok) { setTimeout(ok, 1000); })]).then(leave); }       // where the app opens
  var going = false;
  function onward(turn) {   // to the mesher of the app, which needs real sizes
    if (busy || (going && !(turn > 0))) return; going = true;
    if (!turn && document.activeElement && document.activeElement.blur) document.activeElement.blur();      // a number that is still being typed counts
    var M = solid(); if (!M && Shape.has() && !(turn > 200)) { setTimeout(function () { onward((turn || 0) + 1); }, 50); return; } going = false; if (!M) return;       // the shape is still being worked out
    if (!M.mm) { show('ask', true); $('long').scrollIntoView({ block: 'center' }); $('long').focus({ preventScroll: true }); return; }
    to({ to: 'mesh', m: M });
  }
  $('mesh').addEventListener('click', function () { onward(0); });
  $('fix').addEventListener('click', function () { to({ to: 'outline', made: made }); });
  $('go').addEventListener('click', function () { if (!busy && image) build(main === 'fast').catch(stopped); });
  $('other').addEventListener('click', function () { if (!busy && image) build(false).catch(stopped); });
  $('stop').addEventListener('click', function () { keep('left', '1'); busy = false; location.reload(); });   // loading the page again ends every step at once and gives all memory back
  $('copy').addEventListener('click', function () {
    var b = this, box = $('log'); function said(t) { b.textContent = t; setTimeout(function () { b.textContent = 'Copy the report'; }, 2000); }
    function pick() { box.focus(); box.setSelectionRange(0, box.value.length); said('Selected, now tap Copy'); }
    if (navigator.clipboard) navigator.clipboard.writeText(box.value).then(function () { said('Copied'); }, pick); else pick();
  });
  $('drop').addEventListener('click', function () {
    if (busy) return; if (!sure) { sure = true; this.textContent = 'Tap again to delete it. The next shape needs the download again.'; return; }
    S.names().then(function (k) { return Promise.all(k.filter(function (x) { return String(x).indexOf(NET) === 0; }).map(S.del)); }).then(function () { dropper(false); if (image) offer(); });
  });

  /* ---------- the start ---------- */
  async function begin() {
    var photo = OPEN ? null : await K.get('photo'), was = kept('at'), left = kept('left'), behind = kept('hidden'), old = kept('log');
    if (old) $('log').value = old;
    here().then(function (h) { dropper(h.any); });
    if (photo && await elsewhere()) { $('noneText').textContent = 'The full 3D object is being built in another tab of this app. Go on there, or close that tab first.'; show('none', true); return; }
    ['at', 'left', 'hidden'].forEach(function (k) { keep(k, null); });
    if (photo) { made = photo.made; how = photo.by || ''; image = P3D.framed(photo.px, photo.w, photo.h, 512); }
    if (!image) {
      await Shape.again(function () { return true; });
      if (Shape.has()) { show('foot', true); if (ON) { try { history.replaceState(null, '', '#open'); } catch (e) { /* the address keeps its ending */ } onward(0); } } if (photo || !Shape.has()) { if (photo) $('noneText').textContent = 'Nothing is left of the object in this cut-out. Go back to Photo and pick the object again.'; else if (OPEN) $('noneText').textContent = 'The full 3D object is no longer on this device. Go back to Photo and make a new one.'; show('none', true); }
      return;
    }
    photo = null; if (was && kept('of') !== String(mark())) was = null; seen();       // what is told of another picture is over
    try { card = !PHONE && navigator.gpu ? await navigator.gpu.requestAdapter() : null; } catch (e) { card = null; }
    await waiting(); var ready = (await here()).left < 8;
    if (was || half) {
      show('last', true); var where = half ? 'The parts that were finished are kept, so it can go on from there.' : 'What was downloaded is kept.';
      $('lastText').textContent = (!was ? '' : left ? 'It was left at "' + was + '". ' : 'The phone closed the page at "' + was + '"' + (behind ? ' while it was in the background. ' : ', most likely because memory ran out. ')) + where;
      if (was && !left) say('CLOSED by the phone at: ' + was + (behind ? ' (while in the background)' : ''));
      if (half && was && !left && ready) {   // with the network here it goes on by itself, twice at most without getting further, and the second time with one thread
        var tries = (kept('tries') || '').split(':'), same = +tries[0] === half.next ? +tries[1] + 1 : 1; keep('tries', half.next + ':' + same); if (same > 1) keep('one', '1'); if (same < 3) setTimeout(function () { if (!busy && half) goOn(); }, 1500);
      }
    }
    show('two', true); await offer();
  }
  function goOn() { var h = half; half = null; if (h && image) build(kept('way') === 'fast' && !!card, h).catch(stopped); }
  $('on').addEventListener('click', function () { if (!busy) goOn(); });
  settle(function () { begin().catch(stopped); });
})();
