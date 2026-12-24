/* FEM Sketch: Photo, the place beside the 2D sketch and 3D. The picture is read on this device and never sent anywhere.
   It opens on Add photo and the models kept last (#phHome). Steps: add a photo -> the object is found -> choose a flat part or a full 3D object.
   Flat part: check the outline by hand -> give one known length -> choose what to build: a 3D model or a 2D sketch. The outline goes to the 2D sketch
   through FEMSketch.x.addOutline, or with its holes into a solid (source/photo/solid.js) that uimodel.js (FEMModelUI) shows on this same screen, where its sizes are typed.
   Full 3D object: the cut-out goes into a store on the device (FEMKept, full3d/keep.js), and the page in full3d/ takes it from there.
   The object is found by a small trained network (full3d/cut.js), and its edge by the search in source/photo/outline.js (FEMPhoto), which also works alone
   where the network cannot be had, which is then said on the screen. What a finger paints in or rubs out goes into the outline and into the cut-out alike. The version of the app that is one single file has no folder beside it: there is only the flat part, found by the search alone. */
(function () {
  'use strict';
  var P = window.FEMPhoto, F = window.FEMSolid, M = window.FEMModelUI, hyp = Math.hypot, PI = Math.PI;
  function $(id) { return document.getElementById(id); }
  var K = window.FEMKept, FULL = window.__PWA__ && K ? 'full3d/' : '';      // the folder with the full 3D object, beside the page
  var SIDE = 320;              // the network that finds the object sees the picture squeezed to this
  var MAXSIDE = 1280;          // a photo is made this small before the search: enough for an outline, and light on a phone's memory
  var SHARP = 1024;            // and the full 3D object gets it this small, drawn straight from the photo
  var COLORS = ['#ff2d95', '#00b7ff', '#ffb400', '#2fd07a', '#b388ff', '#ff7043', '#26c6da', '#d4e157'];
  var TITLE = { busy: 'Add photo', pick: 'Pick the object', kind: 'Your object', correct: 'Check the outline', size: 'Give one length', build: 'Build it as', model: 'Your 3D model' };
  var HOLE = '#00b7ff';
  var UNIT = { mm: 0.001, cm: 0.01, m: 1 };
  var st = null;               // the flow while it is open
  var cv, g, cw = 320, ch = 320, dpr = 1, view = { k: 1, ox: 0, oy: 0 };

  /* ---------- picture and screen ---------- */
  function toScr(p) { return [view.ox + p[0] * view.k, view.oy + p[1] * view.k]; }
  function toPic(x, y) { return [Math.max(0, Math.min(st.W, (x - view.ox) / view.k)), Math.max(0, Math.min(st.H, (y - view.oy) / view.k))]; }
  function raw(x, y) { return [(x - view.ox) / view.k, (y - view.oy) / view.k]; }      // beside the picture too: the brush reaches in from there
  function resize() {
    if (!st || (st.step === 'busy' && !st.pic)) { draw(); return; }
    var r = cv.getBoundingClientRect(); cw = r.width > 1 ? r.width : 320; ch = r.height > 1 ? r.height : 320;
    dpr = Math.min(3, window.devicePixelRatio || 1);
    var pw = Math.round(cw * dpr), ph = Math.round(ch * dpr);
    if (cv.width !== pw) cv.width = pw;
    if (cv.height !== ph) cv.height = ph;
    if (!st.W) { draw(); return; }        // a model opened again without its photo
    var pad = 14; view.k = Math.min((cw - 2 * pad) / st.W, (ch - 2 * pad) / st.H);
    view.ox = (cw - st.W * view.k) / 2; view.oy = (ch - st.H * view.k) / 2;
    draw();
  }
  function copy(o) { return { pts: o.pts.map(function (p) { return [p[0], p[1]]; }), sweep: o.sweep.slice() }; }
  function arcsIn(o) { return o.sweep.filter(function (s) { return s !== 0; }).length; }
  function dist(a, b) { return hyp(b[0] - a[0], b[1] - a[1]); }
  /* the point half way along side k of the outline */
  function midOf(o, k) {
    var a = o.pts[k], b = o.pts[(k + 1) % o.pts.length], sw = o.sweep[k], arc = sw ? P.arcOf(a, b, sw) : null;
    if (!arc) return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    return [arc.c[0] + arc.r * Math.cos(arc.a0 + sw / 2), arc.c[1] + arc.r * Math.sin(arc.a0 + sw / 2)];
  }

  /* Holes are kept where the photo has them. Squaring up turns the outline a little, and the holes are shown and used turned with it. */
  function shown(h) { return st.turns.reduce(function (o, t) { return P.turn(o, t.by, t.about); }, h.o); }
  function onPhoto(o) { for (var i = st.turns.length - 1; i >= 0; i--) o = P.turn(o, -st.turns[i].by, st.turns[i].about); return o; }
  function holesOn() { return st.holes.filter(function (h) { return h.on; }); }
  function holeAt(p) { for (var i = 0; i < st.holes.length; i++) if (F.inside(P.sample(shown(st.holes[i]), 48), p[0], p[1])) return i; return -1; }
  /* The holes found in an object. From the holes before, those put in by hand stay, and one that was left out stays left out. */
  function holesOf(obj, was) {
    var out = (obj.rings || []).map(function (o) { return { o: copy(o), on: true, own: false }; });
    (was || []).forEach(function (h) {
      var c = F.middle(h.o), twin = out.filter(function (q) { return F.inside(P.sample(q.o, 48), c[0], c[1]); })[0];
      if (twin) twin.on = h.on; else if (h.own) out.push(h);
    });
    return out;
  }

  /* ---------- opening ---------- */
  function decode(file) {
    function viaImg() {
      return new Promise(function (res, rej) {
        var u = URL.createObjectURL(file), im = new Image();
        im.onload = function () { im.blobUrl = u; res(im); }; im.onerror = function () { URL.revokeObjectURL(u); rej(new Error('not a picture')); }; im.src = u;
      });
    }
    return viaImg().catch(function (e) { if (window.createImageBitmap) return window.createImageBitmap(file, { imageOrientation: 'from-image' }); throw e; });   // the photo the way it was held
  }
  function onFile(e) {
    var f = e.target.files && e.target.files[0]; e.target.value = '';
    if (!f) return;
    var job = st = { step: 'busy' }; hush(); $('photo').hidden = false; fresh();
    decode(f).then(function (src) {
      if (st !== job) { if (src.close) src.close(); return; }      // cancelled, or another photo was chosen meanwhile
      var W = src.naturalWidth || src.width, H = src.naturalHeight || src.height;
      if (!(W > 0 && H > 0)) throw new Error('empty picture');
      var small, q = Math.min(1, SHARP / Math.max(W, H));       // these two first and in this order, as on the test page: a browser may draw a later one from the smaller copy it made before
      if (FULL) { job.sharp = drawn(src, Math.max(1, Math.round(W * q)), Math.max(1, Math.round(H * q))); small = drawn(src, SIDE, SIDE).getContext('2d').getImageData(0, 0, SIDE, SIDE).data; }
      var k = Math.min(1, MAXSIDE / Math.max(W, H)), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(W * k)); c.height = Math.max(1, Math.round(H * k));
      var x = c.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.drawImage(src, 0, 0, c.width, c.height);
      var img = x.getImageData(0, 0, c.width, c.height);
      if (src.close) src.close();
      if (src.blobUrl) URL.revokeObjectURL(src.blobUrl);
      return look(job, img, c, small);
    }).catch(function () { if (st === job) { close(); say('That file could not be read as a picture.', 'warn'); } });
  }
  /* the whole picture as the networks take it, drawn straight from the photo */
  function drawn(src, w, h) { var s = document.createElement('canvas'), g2; s.width = w; s.height = h; g2 = s.getContext('2d', { willReadFrequently: true }); g2.imageSmoothingQuality = 'high'; g2.drawImage(src, 0, 0, w, h); g2.getImageData(0, 0, 1, 1); return s; }       // reading a dot has it drawn now and not later
  function look(job, img, c, small) {
    job.pic = c; job.W = img.width; job.H = img.height; setTimeout(function () { if (st === job && job.skip) { job.slow = true; sync(); } }, 10000); fresh();
    job.again = function () { var next = st = { step: 'busy', sharp: job.sharp }; fresh(); look(next, img, c, small); };
    return find(job, img, small).then(function (cut) { setTimeout(function () { if (st === job) open(img, c, cut, job); }, 30); });      // the busy line shows before the search starts
  }
  /* Where the object is, roughly: { m, w, h }, w x h numbers from 0 to 1 over the whole picture. From the picture itself where it is cut out already, and
     otherwise from the trained network, which works away from the page. Null where that cannot be had: then the search in outline.js finds it alone, and job.lost says why. */
  function find(job, img, small) {
    var n = img.width * img.height, D = img.data, clear = 0, i; for (i = 0; i < n; i++) if (D[4 * i + 3] < 20) clear++;
    if (clear > 0.02 * n) { var a = new Float32Array(n); for (i = 0; i < n; i++) a[i] = D[4 * i + 3] / 255; return Promise.resolve({ m: a, w: img.width, h: img.height, own: true }); }
    if (!FULL || !window.Worker) return Promise.resolve(null);
    return new Promise(function (ok) {
      var w = null, turn = 0, wait = 0; function over(v) { clearTimeout(wait); job.skip = null; if (w) w.terminate(); w = null; ok(v); }
      function failed(why) {       // a phone short of memory often manages the second time
        clearTimeout(wait); if (w) w.terminate(); w = null; if (turn < 2) return setTimeout(function () { if (job.skip && st === job) start(); }, 400);
        job.lost = String(why || 'no reason given').replace(/\s+/g, ' ').slice(0, 120); over(null);
      }
      function start() {
        turn++; try { w = new window.Worker(FULL + 'cut.js', { type: 'module' }); } catch (e) { return failed(e && e.message); }
        w.onmessage = function (e) {
          var d = e.data; if (d.m) return over({ m: d.m, w: SIDE, h: SIDE, net: true });
          if (d.bad) return failed(d.bad);
          job.first = false; flag('finder', '1'); if (st === job) sync();       // everything is here, now it looks, which takes a few seconds
          clearTimeout(wait); wait = setTimeout(function () { failed('no answer'); }, 45000);
        };
        w.onerror = function (e) { failed(e && e.message || 'it could not be loaded'); };
        w.postMessage({ px: small });
      }
      job.skip = function () { job.lost = 'skip'; over(null); }; job.first = !flag('finder'); start(); sync();
    });
  }
  function flag(k, v) { try { if (v) localStorage.setItem('femmobile.' + k, v); return localStorage.getItem('femmobile.' + k); } catch (e) { return ''; } }
  /* a short message over Photo, with a button when there is something to take back */
  var sayT = 0;
  function say(msg, kind, btn, fn) {
    var t = $('toastP'), b = t.lastElementChild; clearTimeout(sayT); t.firstElementChild.textContent = msg; t.className = kind || '';
    b.hidden = !btn; b.textContent = btn || ''; b.onclick = btn ? function () { hush(); fn(); } : null; t.hidden = false; sayT = setTimeout(hush, btn ? 8000 : 5000);
  }
  function hush() { clearTimeout(sayT); var t = $('toastP'); t.hidden = true; t.lastElementChild.onclick = null; }
  function place(to) { var x = window.FEMSketch && window.FEMSketch.x; if (x && x.go) x.go(to); }
  /* img = { data, width, height }; pic = something to draw as the backdrop (a canvas), or nothing; cut = where the object is, from find(), or nothing */
  function open(img, pic, cut, job) {
    st = { cut: cut || null, net: null, way: '', step: 'pick', W: img.width, H: img.height, pic: pic || null, sharp: job && job.sharp || null, veil: null, scan: P.scan(img), obj: null, tap: null, o: null, holes: [], turns: [], hist: [], sel: -1, drag: null, tol: 0, A: null, B: null, msg: '', len: '', unit: 'm', brush: '', reach: 14, loose: [], own: false, ref: null, alone: '', why: '', by: '', again: null };
    $('phReach').value = st.reach;
    $('photo').hidden = false; $('phLen').value = ''; $('phUnit').value = 'm';
    cv = $('phCv'); g = cv.getContext('2d');
    st.net = cut ? P.cutout(st.scan, cut.m, cut.w, cut.h, cut.exact) : null;
    if (st.net) { choose(st.net, null); return resize(); }
    var why = job && job.lost; if (why || (cut && cut.net)) {       // said for as long as it holds, since this outline is the weaker one
      st.alone = why === 'skip' ? 'You went on without the tool that finds the object.' : why ? 'The tool that finds the object did not run' + (/memory/i.test(why) ? ', because memory ran out' : /fetch|import|load|network|connection/i.test(why) ? ', because it could not be downloaded' : /no answer/.test(why) ? ', because it gave no answer' : '') + '.' : 'The tool that finds the object saw none in this photo.';
      st.why = why && why !== 'skip' ? ' (' + why + ')' : ''; st.again = why ? job.again : null;       // where it saw nothing, it would see nothing again
    }
    var mid = st.scan.objects.length ? null : P.at(st.scan, st.W / 2, st.H / 2);   // nothing stood out: most photos have the object in the middle
    if (mid) { choose(mid, null); if (!st.alone) st.msg = 'This is what lies in the middle of the photo. If it is not your object, go Back and tap your object.'; }
    else if (st.scan.objects.length === 1) choose(st.scan.objects[0], null); else go('pick');
    fresh();
  }
  function close() { if (st && st.skip) st.skip(); st = null; if (M) M.stop(); $('photo').hidden = true; }
  function choose(obj, tap, more, stay) {   // more: the same object grown or joined, so Undo leads back to what it was; stay: the outline is being checked already
    if (more) keep(); else { st.hist = []; st.loose = []; }
    if (!obj.base) obj.base = { o: copy(obj.outline), holes: (obj.rings || []).map(copy) };       // as it was found, to tell what hands changed
    st.obj = obj; st.tap = tap; st.o = copy(obj.outline); st.tol = obj.tol; st.sel = -1; st.msg = ''; st.ref = null; st.own = st.adding = st.holing = false; if (!more) st.made = null;
    st.holes = holesOf(obj, more ? st.holes : null); st.turns = [];
    st.A = st.B = null; st.marked = false; $('phLen').value = ''; go(more || stay || !FULL ? 'correct' : 'kind');
  }
  /* The known length starts on the longest straight side, or right across where there is none. Markers that the user has not placed
     follow the outline as it is corrected; a length typed for another pair of points is taken out, so that it cannot set a wrong scale. */
  function markers() {
    var o = st.o, n = o.pts.length, best = -1, len = 0, k;
    if (st.marked && st.A) return;
    for (k = 0; k < n; k++) { var d = dist(o.pts[k], o.pts[(k + 1) % n]); if (!o.sweep[k] && d > len) { len = d; best = k; } }
    if (best < 0) for (k = 0; k < n; k++) { var e = dist(o.pts[k], o.pts[(k + 1) % n]); if (e > len) { len = e; best = k; } }
    var A = o.pts[best].slice(), B = o.pts[(best + 1) % n].slice();
    if (st.A && Math.max(dist(A, st.A), dist(B, st.B)) > 0.05 * len) $('phLen').value = '';
    st.A = A; st.B = B;
  }
  function go(step) { st.step = step; st.veil = null; if (step !== 'build') st.msg3 = ''; if (step !== 'correct') { st.adding = st.holing = false; st.brush = ''; st.loose = []; } if (step !== 'model') M.stop(); fresh(); $('phPanel').scrollTop = 0; }
  /* what is left out of a full 3D object is grey, on the choice as sharp as it is handed over */
  function look3() { if ((st.step === 'kind' && st.veil) || !FULL || !st.obj || !st.pic || (st.step !== 'kind' && !(st.step === 'correct' && fromNet()))) return; var d = cutOut(st.step === 'kind' ? 0 : 480); st.veil = veil(d); }
  /* the panel's height changes with its words and buttons, and the picture takes what is left: measure again after each change */
  function fresh() { look3(); sync(); resize(); }
  function redo() { st.msg = ''; fresh(); }      // after a size, a chip or an arrow of the 3D model

  /* ---------- what the panel says ---------- */
  function fmt(v) { return v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v >= 1 ? v.toFixed(2) : v.toFixed(3); }
  function scale() {
    var v = parseFloat(String($('phLen').value).replace(',', '.')), d = dist(st.A, st.B);
    return v > 0 && isFinite(v) && d > 2 ? v * UNIT[$('phUnit').value] / d : 0;
  }
  function metres() { return P.toMetres(st.o, scale()); }
  function sync() {
    var s = st.step, n = st.scan ? st.scan.objects.length : 0, o = st.o, hint = '', note = '';
    $('phTitle').textContent = st.leaving ? 'Full 3D object' : TITLE[s];
    if (s === 'busy') hint = st.leaving ? 'Opening the full 3D object...' : st.first ? 'Getting the tool that finds the object, about 20 MB. It stays on this device for the next photos. Without it, parts of the object can be missed.' : 'Looking for the object in the photo...' + (st.slow ? ' This takes longer than usual. Without this tool, parts of the object can be missed.' : '');
    if (s === 'kind') hint = 'This is your object, and what is grey is left out. Tap what to build from it.' + (st.msg || st.alone ? '' : ' If it is the wrong one, go Back and tap yours.') + ' If a part is missing, press Correct the outline and paint it in.';
    var alone = st.alone && (s === 'pick' || (s === 'kind' && !mended()));       // once corrected by hand, it is the user's own outline
    if (alone) note = st.alone + (s === 'kind' ? ' This outline comes from the colours alone and can miss parts of the object.' : '');
    if (s === 'pick') hint = st.brush ? 'Paint over your whole object with a finger. After that you can add to it and rub out.' : n > 1 ? 'This photo shows ' + n + ' objects. Tap the one to use.' : n === 1 ? 'Tap the object to use, or another spot to look for an object there.' : 'No object stood out in this photo. Tap the object to look for it there.';
    if (s === 'correct') {
      hint = st.brush === 'add' ? 'Paint over what is missing, starting on the object. For a thin part, make the brush smaller.' : st.brush ? 'Rub out what does not belong to the object.' : st.holing ? 'Tap a hole of the object to take it in. A tap on a hole that is marked leaves it out.' : st.adding ? 'Tap another part of the object, such as a lid or a base, to add it to the outline.' : 'If a part is missing, press Brush: add and paint it in with a finger. Brush: erase takes a part away. You can also drag a corner to move it, or drag the small dot on a side to bend or straighten it, or tap that dot to add a corner.';
      note = o.pts.length + ' sides, ' + arcsIn(o) + (arcsIn(o) === 1 ? ' arc.' : ' arcs.');
      if (fromNet() && !st.brush && FULL) note += ' The outline is for a flat part. A full 3D object takes all that is not grey.';
      if (st.loose.length) note = 'What is yellow does not touch the object yet, so it does not count. Paint on until they meet.';
      else if (st.obj.cut) note += ' The edge of the photo cuts this object.';
      if (st.holes.length && !st.brush) {
        var on = holesOn().length;
        note += ' ' + (on === st.holes.length ? (on === 1 ? '1 hole' : on + ' holes') : on + ' of ' + st.holes.length + ' holes') + ' marked in blue for the ' + (FULL ? 'flat part' : '3D model') + '. Tap one to leave it out or take it in again.';
      }
    }
    if (s === 'size') hint = 'Drag the two markers onto a length you know, then type that length. It sets the size in both directions, so the photo should be taken straight on.';
    if (s === 'build') {
      var m = metres(), S = P.sample(m, 64), x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      S.forEach(function (p) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; });
      hint = 'The outline is ' + fmt(x1 - x0) + ' m wide and ' + fmt(y1 - y0) + ' m high' + (F.lean(st.o) ? ', leaning as it does in the photo.' : '.');
      var ring = m.pts.length === 2 && Math.abs(Math.abs(m.sweep[0]) - PI) < 1e-6 && Math.abs(m.sweep[0] - m.sweep[1]) < 1e-6;
      note = st.msg3 || 'The 3D model gets a depth that you type' + (holesOn().length ? ', and its ' + (holesOn().length === 1 ? 'hole' : holesOn().length + ' holes') : '') + '. In the 2D sketch the outline becomes ' + (ring ? 'one ring' : 'a frame of ' + m.pts.length + ' members') + ' along its edge, ready for supports and loads. It is not a filled plate.';
    }
    if (s === 'model') { var said = M.note(); hint = M.hint(); note = said[0]; }
    if (st.msg) note = st.msg;
    $('phHint').textContent = hint;
    $('phNote').textContent = note; $('phNote').hidden = !note; $('phNote').classList.toggle('warn', !!st.msg || !!st.msg3 || !!alone || (s === 'model' && said[1]));
    $('phTools').hidden = s !== 'correct'; $('phBrush').hidden = !st.brush;
    $('phHelp').hidden = !(s === 'pick' || (alone && st.again)); $('phRetry').hidden = !st.again; $('phDraw').hidden = s !== 'pick'; $('phDraw').textContent = st.brush ? 'Stop painting' : 'Paint it by hand';
    $('phKind').hidden = s !== 'kind'; $('phSkip').hidden = !(s === 'busy' && st.skip && (st.first || st.slow));       // not offered as the next thing to press while it is only looking
    $('phSize').hidden = s !== 'size';
    $('phBuild').hidden = s !== 'build';
    $('phModel').hidden = s !== 'model'; if (s === 'model') M.sync();
    $('phRemove').hidden = !(s === 'model' && !st.o);
    $('phBack').hidden = s === 'busy' || s === 'pick' || (s === 'model' && !st.o);
    $('phOther').hidden = !(s === 'pick' || s === 'kind' || s === 'correct');
    $('phNext').hidden = !(s === 'correct' || s === 'size' || s === 'model'); $('phNext').textContent = s === 'model' ? 'Done' : 'Next';
    if (s === 'correct') {
      $('phUndo').disabled = !st.hist.length;
      $('phDrop').disabled = !(st.sel >= 0 && o.pts.length > 3);
      ['phSimpler', 'phMore', 'phSquare', 'phDrop', 'phAdd', 'phHole'].forEach(function (id) { $(id).hidden = !!st.brush; }); $('phStop').hidden = !st.brush;       // with the brush in hand only what goes with it
      $('phPaint').classList.toggle('on', st.brush === 'add'); $('phErase').classList.toggle('on', st.brush === 'erase'); $('phPaint').setAttribute('aria-pressed', st.brush === 'add'); $('phErase').setAttribute('aria-pressed', st.brush === 'erase');
      $('phColor').hidden = !st.tap || !!st.brush;
      var gr = st.obj.grown;
      $('phAdd').textContent = st.adding ? 'Stop adding' : 'Add a part';
      $('phHole').textContent = st.holing ? 'Stop holes' : 'Add a hole';
      $('phWider').hidden = !!st.brush || !(gr && gr.k < gr.n - 1);
      $('phLess').hidden = !!st.brush || !(gr && gr.k > 0);
    }
  }

  /* ---------- drawing ---------- */
  function backdrop() {
    g.fillStyle = '#14171c'; g.fillRect(view.ox, view.oy, st.W * view.k, st.H * view.k);
    if (st.pic) { try { g.drawImage(st.pic, view.ox, view.oy, st.W * view.k, st.H * view.k); } catch (err) { /* the picture stays hidden, the outline still shows */ } }
  }
  function lay(o) { P.sample(o, 72).forEach(function (p, i) { var s = toScr(p); if (i) g.lineTo(s[0], s[1]); else g.moveTo(s[0], s[1]); }); g.closePath(); }
  function trace(o) { g.beginPath(); lay(o); }
  function line2(o, color, w) {
    g.lineJoin = 'round'; trace(o); g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = w + 2.5; g.stroke();
    trace(o); g.strokeStyle = color; g.lineWidth = w; g.stroke();
  }
  function dot(p, r, fill, ring) { var s = toScr(p); g.beginPath(); g.arc(s[0], s[1], r, 0, 2 * PI); g.fillStyle = fill; g.fill(); g.lineWidth = 2; g.strokeStyle = ring; g.stroke(); }
  /* a stroke of the brush, as wide as it reaches */
  function smear(q, color) {
    g.lineCap = g.lineJoin = 'round'; g.lineWidth = 2 * q.r * view.k; g.strokeStyle = color; g.beginPath();
    q.path.forEach(function (p, i) { var s = toScr(p); if (i) g.lineTo(s[0], s[1]); else { g.moveTo(s[0], s[1]); g.lineTo(s[0] + 0.01, s[1]); } }); g.stroke(); g.lineCap = 'butt';
  }
  function smears() {
    st.loose.forEach(function (q) { smear(q, 'rgba(255,212,0,.55)'); });
    if (st.drag && st.drag.path) smear(st.drag, st.brush === 'erase' ? 'rgba(11,13,16,.62)' : 'rgba(255,45,149,.5)');
    if (st.ring) { g.beginPath(); g.arc(cw / 2, ch / 2, st.reach, 0, 2 * PI); g.fillStyle = 'rgba(255,45,149,.4)'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke(); }
  }
  function scene(loupe) {
    var s = st.step, o = st.o, k;
    backdrop();
    if (s === 'pick') st.scan.objects.forEach(function (ob, i) {
      var c = COLORS[i % COLORS.length], b = toScr([(ob.box[0] + ob.box[2]) / 2, (ob.box[1] + ob.box[3]) / 2]);
      trace(ob.outline); g.fillStyle = 'rgba(255,255,255,.16)'; g.fill(); line2(ob.outline, c, 3);
      if (loupe) return;
      g.beginPath(); g.arc(b[0], b[1], 13, 0, 2 * PI); g.fillStyle = c; g.fill(); g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke();
      g.fillStyle = '#111'; g.font = '600 14px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(i + 1), b[0], b[1] + 0.5);
    });
    if (s === 'pick') smears();
    if (!o || s === 'pick' || s === 'busy') return;
    if (st.veil) g.drawImage(st.veil, view.ox, view.oy, st.W * view.k, st.H * view.k); else { g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(view.ox, view.oy, st.W * view.k, st.H * view.k); }
    if (s === 'kind' && st.veil && fromNet()) return;       // here the cut-out itself is the object
    trace(o); holesOn().forEach(function (h) { lay(shown(h)); }); g.fillStyle = 'rgba(255,45,149,.14)'; g.fill('evenodd'); line2(o, COLORS[0], s === 'correct' ? 2.5 : 2);
    st.holes.forEach(function (h) {     // taken in: blue all round; left out: a thin broken line
      if (h.on) { line2(shown(h), HOLE, 2.5); return; }
      if (s !== 'correct') return;
      trace(shown(h)); if (g.setLineDash) g.setLineDash([5, 5]); g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 1.5; g.stroke(); if (g.setLineDash) g.setLineDash([]);
    });
    if (s === 'correct' && st.brush) smears();
    else if (s === 'correct') {
      for (k = 0; k < o.pts.length; k++) dot(midOf(o, k), 4.5, 'rgba(255,255,255,.85)', COLORS[0]);
      for (k = 0; k < o.pts.length; k++) dot(o.pts[k], k === st.sel ? 9 : 7, k === st.sel ? COLORS[0] : '#fff', k === st.sel ? '#fff' : '#111');
    }
    if (s === 'size') {
      var a = toScr(st.A), b = toScr(st.B);
      g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.strokeStyle = '#111'; g.lineWidth = 5; g.stroke();
      g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.strokeStyle = '#ffd400'; g.lineWidth = 2.5; g.stroke();
      dot(st.A, 9, '#ffd400', '#111'); dot(st.B, 9, '#ffd400', '#111');
      var v = String($('phLen').value || '').trim();
      if (v && !loupe) {
        var t = v + ' ' + $('phUnit').value, mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2 - 16;
        g.font = '600 14px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        var w = g.measureText(t).width + 12; g.fillStyle = 'rgba(17,17,17,.85)'; g.fillRect(mx - w / 2, my - 11, w, 22); g.fillStyle = '#ffd400'; g.fillText(t, mx, my + 0.5);
      }
    }
  }
  function draw() {
    if (!st || !g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#0b0d10'; g.fillRect(0, 0, cw, ch);
    if (st.step === 'busy') { if (st.pic) { backdrop(); g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(view.ox, view.oy, st.W * view.k, st.H * view.k); } return; }
    if (st.step === 'model') return M.draw(g, cw, ch, dpr);
    scene(false);
    var d = st.drag;
    if (d && d.moved) {       // a closer look at the spot under the finger, which the finger hides
      var L = Math.min(116, cw * 0.34), z = 2.6, lx = d.x < cw / 2 ? cw - L - 8 : 8, ly = 8;
      g.save(); g.beginPath(); g.rect(lx, ly, L, L); g.clip();
      g.fillStyle = '#0b0d10'; g.fillRect(lx, ly, L, L);
      g.translate(lx + L / 2, ly + L / 2); g.scale(z, z); g.translate(-d.x, -d.y);
      scene(true); g.restore();
      g.strokeStyle = '#fff'; g.lineWidth = 2; g.strokeRect(lx, ly, L, L);
      g.beginPath(); g.moveTo(lx + L / 2 - 9, ly + L / 2); g.lineTo(lx + L / 2 + 9, ly + L / 2); g.moveTo(lx + L / 2, ly + L / 2 - 9); g.lineTo(lx + L / 2, ly + L / 2 + 9);
      g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 1; g.stroke();
    }
  }

  /* ---------- fingers ---------- */
  function where(e) { var r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  function keep() { st.hist.push({ s: JSON.stringify({ o: st.o, tol: st.tol, holes: st.holes, turns: st.turns, own: st.own, ref: st.ref, loose: st.loose }), obj: st.obj }); if (st.hist.length > 40) st.hist.shift(); }
  function grab(x, y) {
    var o = st.o, best = null, k, s, d;
    if (st.step === 'correct') {
      for (k = 0; k < o.pts.length; k++) { s = toScr(o.pts[k]); d = hyp(s[0] - x, s[1] - y); if (d < 26 && (!best || d < best.d)) best = { kind: 'pt', k: k, d: d }; }
      for (k = 0; k < o.pts.length; k++) { s = toScr(midOf(o, k)); d = hyp(s[0] - x, s[1] - y) + 6; if (d < 26 && (!best || d < best.d)) best = { kind: 'mid', k: k, d: d }; }   // a corner wins a tie
    } else if (st.step === 'size') {
      ['A', 'B'].forEach(function (m) { s = toScr(st[m]); d = hyp(s[0] - x, s[1] - y); if (d < 34 && (!best || d < best.d)) best = { kind: 'mark', k: m, d: d }; });
    }
    return best;
  }
  /* side k bent so that it passes through the point m; straight when m is back on the chord */
  function bend(k, m) {
    var o = st.o, a = o.pts[k], b = o.pts[(k + 1) % o.pts.length], c = dist(a, b); if (!(c > 0)) return;
    var nx = -(b[1] - a[1]) / c, ny = (b[0] - a[0]) / c, off = (m[0] - (a[0] + b[0]) / 2) * nx + (m[1] - (a[1] + b[1]) / 2) * ny;
    if (Math.abs(off) * view.k < 6) { o.sweep[k] = 0; return; }
    var ua = [a[0] - m[0], a[1] - m[1]], ub = [b[0] - m[0], b[1] - m[1]], la = hyp(ua[0], ua[1]), lb = hyp(ub[0], ub[1]); if (!(la > 0 && lb > 0)) return;
    var ang = Math.acos(Math.max(-1, Math.min(1, (ua[0] * ub[0] + ua[1] * ub[1]) / (la * lb))));
    o.sweep[k] = (off < 0 ? 1 : -1) * Math.min(1.85 * PI, 2 * (PI - ang));
  }
  function snapMark(p) {
    var best = null; st.o.pts.forEach(function (q) { var d = dist(p, q) * view.k; if (d < 16 && (!best || d < best.d)) best = { d: d, q: q }; });
    return best ? best.q.slice() : p;
  }
  /* a model that is being turned is drawn once for each picture the screen shows */
  function soon() { if (st && !st.due) { var job = st; st.due = true; window.requestAnimationFrame(function () { job.due = false; if (st === job) draw(); }); } }
  function down(e) {
    if (!st || st.step === 'busy' || st.drag) return;
    var p = where(e); e.preventDefault();
    if (st.step === 'model') {
      M.down(e.pointerId, p[0], p[1], M.refused());
      try { if (cv.setPointerCapture && e.pointerId !== undefined) cv.setPointerCapture(e.pointerId); } catch (err) { /* as below */ }
      return;
    }
    st.ring = false;
    if (st.brush) { st.drag = { x: p[0], y: p[1], moved: true, path: [raw(p[0], p[1])], r: st.reach / view.k, id: e.pointerId }; draw(); }
    else st.drag = { x: p[0], y: p[1], x0: p[0], y0: p[1], moved: false, h: st.step === 'correct' && (st.adding || st.holing) ? null : grab(p[0], p[1]), id: e.pointerId };
    try { if (cv.setPointerCapture && e.pointerId !== undefined) cv.setPointerCapture(e.pointerId); } catch (err) { /* not every browser holds a finger for a canvas */ }
  }
  function move(e) {
    if (st && st.step === 'model') { var at = where(e); if (M.move(e.pointerId, at[0], at[1])) { e.preventDefault(); soon(); } return; }
    var d = st && st.drag; if (!d || (e.pointerId !== undefined && d.id !== undefined && e.pointerId !== d.id)) return;
    var p = where(e), h = d.h; e.preventDefault();
    if (d.path) { if (hyp(p[0] - d.x, p[1] - d.y) >= 1.5) { d.x = p[0]; d.y = p[1]; d.path.push(raw(p[0], p[1])); soon(); } return; }
    d.x = p[0]; d.y = p[1];
    if (!d.moved && hyp(p[0] - d.x0, p[1] - d.y0) > 6) { d.moved = !!h; if (h && h.kind !== 'mark') { keep(); st.own = true; st.sel = -1; } }
    if (!d.moved) return;
    var q = toPic(p[0], p[1]);
    if (h.kind === 'pt') st.o.pts[h.k] = q; else if (h.kind === 'mid') bend(h.k, q); else { st[h.k] = snapMark(q); st.marked = true; }
    draw();
  }
  function up(e) {
    if (st && st.step === 'model') { if (M.up(e.pointerId)) redo(); return; }
    var d = st && st.drag; if (!d || (e.pointerId !== undefined && d.id !== undefined && e.pointerId !== d.id)) return;
    st.drag = null; var h = d.h, o = st.o;
    if (d.path) return smeared({ path: d.path, r: d.r });
    if (!d.moved) {
      if (st.step === 'pick') return tapPick(d.x0, d.y0);
      if (st.step === 'correct' && st.adding) return addPart(d.x0, d.y0);
      if (st.step === 'correct') {
        var hi = holeAt(toPic(d.x0, d.y0));
        if (hi >= 0 && !(h && h.d < 13)) { keep(); st.holes[hi].on = !st.holes[hi].on; st.sel = -1; st.msg = ''; return fresh(); }
        if (st.holing) return addHole(d.x0, d.y0);
      }
      if (st.step === 'correct' && h && h.kind === 'pt') st.sel = st.sel === h.k ? -1 : h.k;
      else if (st.step === 'correct' && h && h.kind === 'mid') {       // a tap on the small dot of a side puts a corner there
        keep(); st.own = true; var m = midOf(o, h.k), sw = o.sweep[h.k];
        o.pts.splice(h.k + 1, 0, m); o.sweep.splice(h.k, 1, sw / 2, sw / 2); st.sel = h.k + 1;
      } else if (st.step === 'correct') st.sel = -1;
    }
    st.msg = ''; fresh();
  }
  function tapPick(x, y) {
    if (x < view.ox || y < view.oy || x > view.ox + st.W * view.k || y > view.oy + st.H * view.k) return;
    var q = toPic(x, y), ob = P.at(st.scan, q[0], q[1]);
    if (ob) return choose(ob, ob.picked ? null : q);
    st.msg = 'Nothing was found at that spot. Tap the middle of an evenly coloured part of the object.'; fresh();
  }
  function mended() { return !!st.obj && !!(st.obj.touched || byHand()); }
  /* The outline and holes as hands changed them, beside those that were found. Null where only the brush was used, whose dots the object holds itself. */
  function first(h) { return h.was === undefined ? !h.own : h.was; }       // was this hole there before a hand came
  function byHand() { return st.own || st.holes.some(function (h) { return h.on !== first(h); }) ? { o: st.o, holes: holesOn().map(shown), o0: st.ref || (st.own ? st.obj.base.o : st.o), holes0: st.own && !st.ref ? st.obj.base.holes : st.holes.filter(first).map(shown) } : null; }
  /* A stroke of the brush is done: it goes into the object, and the outline is drawn round it anew. */
  function smeared(q) {
    var add = st.brush === 'add', was = st.step === 'pick' ? null : st.obj, tol = was && !st.own && st.tol !== was.tol ? st.tol : 0, d = P.paint(st.scan, was, add ? st.loose.concat([q]) : [q], add, was ? byHand() : null);
    if (d.why === 'same') { if (was && fromNet() && unsure(q, add)) { keep(); st.obj = touch(was, d.touched); } return fresh(); }
    if (d.why === 'apart') { keep(); st.loose.push(q); st.msg = ''; return fresh(); }
    if (d.why) { st.msg = add ? 'That is too small to become an object. Paint over all of it.' : 'That would rub out the whole object.'; return fresh(); }
    if (was) d.root = was.root || was;
    var held = was ? st.holes.filter(function (h) { return h.on && h.own; }).map(function (h) { return { o: shown(h), on: true, own: true }; }) : [], wait = add ? d.loose : st.loose;
    choose(d, null, !!was, true); st.loose = wait; if (!was) { st.brush = 'add'; st.way = ''; }
    /* the holes are those of the new outline. One put in by hand that is too small to be found there stays, unless the brush went over it */
    st.holes = holesOf(d).concat(held.filter(function (h) {
      var S = P.sample(h.o, 48), c = F.middle(h.o); if (d.rings.some(function (k) { var R = P.sample(k, 48); return S.concat([c]).some(function (p) { return F.inside(R, p[0], p[1]); }) || R.some(function (p) { return F.inside(S, p[0], p[1]); }); })) return false;
      return !q.path.some(function (p, i) { var a = q.path[Math.max(0, i - 1)], n = Math.ceil(dist(a, p) / q.r) || 1, k, m; for (k = 1; k <= n; k++) { m = [a[0] + (p[0] - a[0]) * k / n, a[1] + (p[1] - a[1]) * k / n]; if (F.inside(S, m[0], m[1]) || away(S, m) < q.r) return true; } return false; });
    }));
    if (tol) { st.tol = tol; st.o = P.fit(d.contour, tol, st.scan.work.p.f); }
    fresh();
  }
  /* Does the finder's soft answer say something else under this stroke than the finger, though the outline does not change? */
  function unsure(q, add) { var m = st.cut, r = Math.max(1, q.r / st.W * m.w); return q.path.some(function (p) { for (var y = -r; y <= r; y += 1) for (var x = -r; x <= r; x += 1) { var a = Math.floor(p[0] / st.W * m.w + x), b = Math.floor(p[1] / st.H * m.h + y), v; if (x * x + y * y > r * r || a < 0 || b < 0 || a >= m.w || b >= m.h) continue; v = m.m[b * m.w + a]; if (add ? v < 0.95 : v > 0.05) return true; } return false; }); }
  /* the same object with the dots that a finger went over */
  function touch(was, T) { var d = Object.getOwnPropertyDescriptors(was), i = st.scan.objects.indexOf(was), o; d.touched = { value: T, enumerable: false }; o = Object.defineProperties({}, d); o.root = was.root || was; if (i >= 0) st.scan.objects[i] = o; return o; }
  /* which dots of the working picture a joined part brought, and those that were changed before */
  function marked(ob, was) { var p = st.scan.work.p, T = new Uint8Array(p.w * p.h); ob.px.forEach(function (j) { T[j] = 1; }); was.px.forEach(function (j) { T[j] = 0; }); if (was.touched) was.touched.forEach(function (v, j) { if (v) T[j] = 1; }); return T; }
  function drop(ob) { var i = st.scan.objects.indexOf(ob); if (i >= 0) st.scan.objects.splice(i, 1); }
  /* A further part of the object, found at a tapped spot and joined to the outline. */
  function addPart(x, y) {
    if (x < view.ox || y < view.oy || x > view.ox + st.W * view.k || y > view.oy + st.H * view.k) return;
    var q = toPic(x, y), had = st.scan.objects.length, ob = P.at(st.scan, q[0], q[1]), whole = ob && ob !== st.obj ? P.join(st.scan, st.obj, ob) : null, msg;
    if (!ob) msg = 'Nothing was found at that spot. Tap the middle of an evenly coloured part.';
    else if (ob === st.obj) msg = 'That spot is already inside the outline.';
    else if (!whole) { msg = 'That part lies too far from the outline. Tap a part that lies against it or close to it.'; if (st.scan.objects.length > had) drop(ob); }
    else { whole.part = true; if (fromNet()) { whole.root = st.net; Object.defineProperty(whole, 'touched', { value: marked(whole, st.obj), enumerable: false }); } choose(whole, null, true); msg = (whole.bridged ? 'Part added, joined straight across the gap. ' : 'Part added. ') + 'Tap another part, or go on with Stop adding. Undo takes it off again.'; }
    st.adding = true; st.msg = msg; fresh();
  }

  /* how far a point lies from a closed run of points */
  function away(S, p) {
    return S.reduce(function (d, a, i) { var b = S[(i + 1) % S.length], x = b[0] - a[0], y = b[1] - a[1], l = x * x + y * y, t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / l)) : 0; return Math.min(d, hyp(p[0] - a[0] - t * x, p[1] - a[1] - t * y)); }, Infinity);
  }
  /* A hole at a tapped spot: the find there, or where the photo shows no edge a round hole that gets its size in the 3D model. */
  function addHole(x, y) {
    var q = toPic(x, y), S = P.sample(st.o, 72), o, msg = 'Hole added. Tap another one, or go on with Stop holes.';
    if (!F.inside(S, q[0], q[1])) { st.msg = 'That spot lies outside the outline. Tap a hole inside it.'; return fresh(); }
    var raw = onPhoto(st.o), c = onPhoto({ pts: [q], sweep: [0] }).pts[0]; o = P.hole(st.scan, raw, c[0], c[1]);
    if (o && st.holes.some(function (h) { var m = F.middle(o), n = F.middle(h.o); return F.inside(P.sample(h.o, 48), m[0], m[1]) || F.inside(P.sample(o, 48), n[0], n[1]); })) { st.msg = 'That hole is marked already. Tap it itself to leave it out or take it in.'; return fresh(); }
    if (!o) {
      var b = F.box(raw), r = 0.06 * Math.min(b.w, b.h);
      [raw].concat(st.holes.map(function (h) { return h.o; })).forEach(function (q) { r = Math.min(r, 0.7 * away(P.sample(q, 48), c)); });
      o = r > 1 ? { pts: [[c[0] - r, c[1]], [c[0] + r, c[1]]], sweep: [PI, PI] } : null;
      msg = 'No edge was found there, so a round hole was put in. Its size and place can be typed in the 3D model.';
    }
    if (o === null) { st.msg = 'That spot is too close to the edge or to another hole.'; return fresh(); }
    keep(); st.holes.push({ o: copy(o), on: true, own: true }); st.msg = msg; fresh();
  }
  /* The solid of the outline and the holes taken in. A photo is seldom held quite level: the whole is turned until most of its straight sides
     are level and plumb, so that its width and height are the ones of the object. A hole that does not fit inside is left out, and said. */
  function solid() {
    var by = -F.lean(st.o), about = F.middle(st.o), k = scale(), o = level(st.o), p = F.fromPhoto(o, [], k), why = F.check(p), out = 0, use = [];
    function level(q) { return by ? P.turn(q, by, about) : q; }
    if (why) return { why: why + ' Go Back to Check the outline and correct it there.' };
    var all = holesOn().map(function (h) { return level(shown(h)); }), whole = F.fromPhoto(o, all, k);
    if (!F.check(whole)) p = whole;
    else all.forEach(function (a) { var q = F.fromPhoto(o, use.concat([a]), k); if (F.check(q)) out++; else { use.push(a); p = q; } });
    return { part: p, out: out, by: by, box: F.box(o), turns: by ? st.turns.concat([{ by: by, about: about }]) : st.turns.slice() };
  }
  function toModel() {
    var q = solid(), key; if (q.why) { st.msg3 = q.why; return; }
    key = JSON.stringify([q.part, $('phUnit').value]);
    if (st.made && st.made.key === key) M.resume(st.made.m);        // back from the outline with nothing changed there: the typed sizes are still good
    else {
      var was = st.made && st.made.m, deg = Math.abs(q.by) * 180 / PI, said = deg >= 0.5 ? 'Turned by ' + deg.toFixed(0) + (deg.toFixed(0) === '1' ? ' degree' : ' degrees') + ' to stand level. ' : '', lost = was && M.shape(was.p) !== was.from;
      if (was) q.part.depth = was.p.depth;            // the depth does not hang on the outline
      try { M.start(q.part, { said: said, unit: $('phUnit').value, fresh: redo, pic: st.pic ? { img: st.pic, W: st.W, H: st.H, box: q.box, turns: q.turns } : null }); } catch (e) { M.stop(); st.msg3 = 'This outline cannot be made into a solid. Go Back to Check the outline and try Simpler.'; return; }
      st.made = { key: key, m: M.state() };
    }
    go('model');
    if (lost) { st.msg = 'The outline or its scale changed, so the sizes typed before are gone. The depth is still there.'; fresh(); }
    if (q.out) { st.msg = q.out === 1 ? 'One hole runs over the edge or into another hole, so it is left out.' : q.out + ' holes run over the edge or into another hole, so they are left out.'; fresh(); }
  }
  /* the model kept from last time, without a photo */
  function again() {
    var d = M.saved(); if (!d) { kept(); return; } hush();
    st = { step: 'model', o: null, hist: [], drag: null, msg: '' }; $('photo').hidden = false; cv = $('phCv'); g = cv.getContext('2d');
    M.start(d.part, { unit: d.unit, fresh: redo }); go('model');
  }
  var asked = 0;
  function kept() {
    var d = M.saved(), now = ++asked; $('phFlatRow').hidden = !d; $('phKeptTxt').textContent = d ? (FULL ? 'Flat part: ' : '') + M.words(d) : '';
    if (!FULL) { $('phKept').hidden = !d; return Promise.resolve(); }
    $('phFirst').hidden = !!flag('finder');
    return Promise.all([K.has('shape'), K.get('about'), K.has('photo')]).then(function (r) {
      if (now !== asked) return; var a = r[1] || {};       // a later look has its own answer
      $('phFullRow').hidden = !r[0]; $('phFullTxt').textContent = 'Full 3D object' + (/[a-z]$/.test(a.width || '') ? ': ' + a.width + ' wide, ' + a.height + ' high, ' + a.depth + ' deep.' : ', without a typed length so far.');
      $('phHalfRow').hidden = !r[2]; $('phKept').hidden = !(d || r[0] || r[2]);
    });
  }
  function home() { kept(); $('phHome').scrollTop = 0; helper(); }
  /* ---------- on to the mesher of the 3D screen ---------- */
  function refused(why) { kept(); say(why, 'warn'); clearTimeout(sayT); sayT = setTimeout(hush, 12000); }
  function told(words) { say(words); clearTimeout(sayT); sayT = setTimeout(hush, 30000); }
  function asking() { var x = window.FEMSketch && window.FEMSketch.x; return !st && !!x && x.places() === 'photo'; }       // Photo's first screen is still on show
  function meshFlat() { var d = M.saved(), s; if (!d) { kept(); return; } s = F.surface(d.part); FEMToMesh.open({ name: 'Flat part from a photo', V: s.X, T: s.tri, k: 1000, flat: true }, told, refused, asking); }
  function meshFull(now) {      // now: as it was on the page of the full 3D object, on the way back from there
    return (now ? Promise.resolve(now) : K.get('mesh')).then(function (m) {
      if (!asking()) return; if (!m) { say('Opening the full 3D object...'); return visit('#mesh'); }      // kept before the app could mesh
      if (!m.mm) return say('Its real size is not known yet. Open it and type one length you know, such as the height.', 'warn', 'Open', function () { visit('#open'); });
      FEMToMesh.open({ name: 'Full 3D object from a photo', V: m.V, T: m.T, k: m.mm }, told, refused, asking);
    });
  }

  /* ---------- the full 3D object, in its own folder ---------- */
  /* The folder has a small helper of its own (full3d/sw.js), which lets that page use several processor threads. It is started when Photo opens, so it is there in time. */
  var helped = null;
  function helper() {
    if (!FULL || !navigator.serviceWorker) return Promise.resolve();
    return helped || (helped = navigator.serviceWorker.register(FULL + 'sw.js').then(function (r) {
      return r.active ? null : new Promise(function (ok) { var w = r.installing || r.waiting; if (!w) return ok(); w.addEventListener('statechange', function () { if (w.state === 'activated' || w.state === 'redundant') ok(); }); });
    }).catch(function () { helped = null; }));
  }
  function visit(to, wanted) {      // with no connection the page opens only when it was kept before. wanted: is it still asked for after the wait
    var there = navigator.onLine !== false ? Promise.resolve(true) : window.caches ? window.caches.match(new URL(FULL, location.href).href).catch(function () { return null; }) : Promise.resolve(null);
    return there.then(function (yes) {
      if (!yes) { say('The full 3D object needs a connection the first time.', 'warn'); return false; }
      return Promise.race([helper(), new Promise(function (ok) { setTimeout(ok, 6000); })]).then(function () { if (wanted && !wanted()) return false; window.FEMSketch.x.photo.leave(FULL + to); return true; });
    });
  }
  /* The photo with how much of each dot belongs to the object, no larger than the network can use, or than `side`. What the finder said goes in as it is, with the parts that it
     was only half sure of: laid along one outline first, thin ones such as a straw or a leg were lost. The outline counts only where a hand changed it, its holes or a dot, and
     for an object that was tapped or found by its colours, which is all inside its outline and nothing outside. */
  function fromNet() { var ob = st.obj; return !!st.net && !!ob && (ob.root || ob) === st.net; }
  function cutOut(side) {
    var s = st.sharp || st.pic, q = Math.min(1, (side || SHARP) / Math.max(st.W, st.H)), own = st.sharp && !side, w = own ? s.width : Math.max(1, Math.round(st.W * q)), h = own ? s.height : Math.max(1, Math.round(st.H * q)), n = w * h, i, x, y, c = document.createElement('canvas'); c.width = w; c.height = h;
    var kx = w / st.W, ky = h / st.H, x2 = c.getContext('2d', { willReadFrequently: true }), ob = st.obj, net = fromNet(), m = st.cut, hand = mended(), D, A;
    x2.setTransform(1, 0, 0, 1, 0, 0); x2.drawImage(s, 0, 0, w, h); D = x2.getImageData(0, 0, w, h);
    function painted(o, holes) {     // the inside of an outline without its holes
      x2.setTransform(1, 0, 0, 1, 0, 0); x2.clearRect(0, 0, w, h); x2.fillStyle = x2.strokeStyle = '#000'; x2.beginPath();
      [o].concat(holes).forEach(function (o) { P.sample(o, 96).forEach(function (p, j) { if (j) x2.lineTo(p[0] * kx, p[1] * ky); else x2.moveTo(p[0] * kx, p[1] * ky); }); x2.closePath(); });
      x2.fill('evenodd'); return x2.getImageData(0, 0, w, h).data;
    }
    function wider(M, r) {      // within r dots to each side of a dot that is on
      var O = new Uint8Array(n), S = new Uint8Array(n), a, b;
      for (b = 0; b < h; b++) for (a = 0, i = -1e9; a < w + r; a++) { if (a < w && M[b * w + a]) i = a; if (a >= r && a - i <= 2 * r) S[b * w + a - r] = 1; }
      for (a = 0; a < w; a++) for (b = 0, i = -1e9; b < h + r; b++) { if (b < h && S[b * w + a]) i = b; if (b >= r && b - i <= 2 * r) O[(b - r) * w + a] = 1; }
      return O;
    }
    if (net && !m.own) for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      var u = Math.max(0, Math.min(m.w - 1.001, (x + 0.5) * m.w / w - 0.5)), v = Math.max(0, Math.min(m.h - 1.001, (y + 0.5) * m.h / h - 0.5)), a = Math.floor(u), b = Math.floor(v), fu = u - a, fv = v - b, o = b * m.w + a;
      D.data[4 * (y * w + x) + 3] = 255 * ((m.m[o] * (1 - fu) + m.m[o + 1] * fu) * (1 - fv) + (m.m[o + m.w] * (1 - fu) + m.m[o + m.w + 1] * fu) * fv);
    }
    if (!net || hand) A = painted(st.o, holesOn().map(shown));
    if (!net) for (i = 3; i < 4 * n; i += 4) D.data[i] = A[i];
    else if (hand) {      // what a hand put in is all there, what it took away is gone, with its soft rim
      var p = st.scan.work.p, T = ob.touched, In = new Uint8Array(n), Off = new Uint8Array(n), Cut = new Uint8Array(n), B = byHand(), was = B ? painted(B.o0, B.holes0) : A, rim = Math.ceil(1.2 * st.net.tol * kx);
      for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
        i = y * w + x; var on = A[4 * i + 3] > 127; if (on !== (was[4 * i + 3] > 127)) (on ? In : Cut)[i] = 1; else if (T && T[Math.min(p.h - 1, Math.floor((y + 0.5) / ky / p.f)) * p.w + Math.min(p.w - 1, Math.floor((x + 0.5) / kx / p.f))]) (on ? In : Off)[i] = 1;
      }
      In = wider(In, Math.ceil(p.f * kx)); Off = wider(Off, rim); Cut = wider(Cut, Math.max(rim, Math.ceil(4 * Math.max(w, h) / SIDE)));       // the finder's rim is soft over some of its dots
      for (i = 0; i < n; i++) { var z = 4 * i + 3; if (Cut[i]) Off[i] = 1; if (In[i] && Off[i]) D.data[z] = A[z]; else if (In[i]) D.data[z] = Math.max(D.data[z], A[z]); else if (Off[i]) D.data[z] = Math.min(D.data[z], A[z]); }
    }
    var by = st.by || (net ? ob.part ? 'the network, with a part added by a tap.' : 'the network.' : st.net ? 'a tap, by its colour.' : 'the colours alone. ' + st.alone + st.why + (ob.part ? ' With a part added by hand.' : ''));
    function small(q) { return { pts: q.pts.map(function (p) { return [p[0] * kx, p[1] * ky]; }), sweep: q.sweep.slice() }; }
    return { px: D.data, w: w, h: h, made: Date.now(), by: by + (hand && !(ob.part && !byHand()) && !/by hand/.test(by) ? ' Then corrected by hand.' : ''), outline: { o: small(st.o), tol: st.tol * kx, holes: st.holes.map(function (q) { return { o: small(shown(q)), on: q.on, own: q.own }; }) } };
  }
  /* What the full 3D object leaves out, as a grey that lies over the photo. */
  function veil(d) {
    var c = document.createElement('canvas'), x2, D, i; c.width = d.w; c.height = d.h; x2 = c.getContext('2d'); D = x2.createImageData(d.w, d.h);
    for (i = 0; i < d.px.length; i += 4) { D.data[i] = D.data[i + 1] = D.data[i + 2] = 128; D.data[i + 3] = 0.88 * (255 - d.px[i + 3]); } x2.putImageData(D, 0, 0); return c;
  }
  function toFull() {
    var job = st, d = cutOut(); st.step = 'busy'; st.leaving = true;
    return K.put('photo', d).then(function (ok) {
      function wanted() { if (st === job) return true; K.del('photo').then(kept); return false; }       // Cancel was pressed meanwhile
      if (!ok) { if (st !== job) return; st.leaving = false; go('kind'); st.msg = 'This browser did not let the app keep the photo for the next step. It works in a normal tab, not a private one, on a device with some free space.'; return fresh(); }
      return !wanted() ? null : visit('', wanted).then(function (gone) { if (st !== job) return; if (gone) { close(); kept(); } else { st.leaving = false; go('kind'); } });
    });
  }
  /* Back from the page of the full 3D object, to its mesh or to correct the outline: the photo is still kept, with the cut-out and the outline as they were. */
  function again3() {
    var x = window.FEMSketch && window.FEMSketch.x, from = x && x.places(), way;
    return K.get('go').then(function (to) {
      if (!to) return null; way = to; K.del('go'); if (st || !(Date.now() - to.at < 60000) || (x && x.places() !== 'photo' && x.places() !== from)) return null;       // too late, or the user has gone elsewhere
      if (to.to === 'mesh') { place('photo'); meshFull(to.m); return null; }
      return K.get('photo');
    }).then(function (d) {
      if (!d || st || (way.made && d.made !== way.made)) return;       // another photo by now
      place('photo'); var c = document.createElement('canvas'), n = d.w * d.h, m = new Float32Array(n), i, x2, img; c.width = d.w; c.height = d.h; x2 = c.getContext('2d'); img = x2.createImageData(d.w, d.h);
      for (i = 0; i < 4 * n; i++) if (i % 4 === 3) { m[i >> 2] = d.px[i] / 255; img.data[i] = 255; } else img.data[i] = d.px[i];
      x2.putImageData(img, 0, 0); open(img, c, { m: m, w: d.w, h: d.h, exact: true }); if (!st.obj) return;
      if (st.net && d.outline) { st.o = d.outline.o; st.tol = d.outline.tol; st.holes = d.outline.holes; st.holes.forEach(function (h) { h.was = h.on; }); st.obj.base = { o: copy(st.o), holes: holesOn().map(function (h) { return copy(h.o); }) }; }
      st.by = d.by || ''; if (/^the colours alone/.test(st.by) && !/by hand/.test(st.by)) st.alone = st.by.replace(/^the colours alone\. /, '').replace(/ \([^]*$/, '');
      st.way = 'full'; go('correct');
    });
  }
  function removeFull(keys, said) {
    return Promise.all(keys.map(K.get)).then(function (was) {
      return Promise.all(keys.map(K.del)).then(function (gone) {
        kept(); if (!gone[0]) return say('This browser did not let the app remove it.', 'warn');
        say(said, '', 'Undo', function () { Promise.all(keys.map(function (k, i) { return was[i] === undefined ? null : K.put(k, was[i]); })).then(kept); });
      });
    });
  }
  /* The kept model goes from the device at once. Until the message is gone, Undo can write it back. */
  function remove() {
    var was = M.drop(); if (st) close(); place('photo'); kept();
    if (was) say('The 3D model is removed from this device.', '', 'Undo', function () { M.putBack(was); kept(); }); else say('This browser did not let the app remove the model.', 'warn');
  }

  /* ---------- buttons ---------- */
  function refit(f) {
    var C = st.obj.contour, fine = st.scan.work ? st.scan.work.p.f : 1, B = st.obj.box, diag = hyp(B[2] - B[0], B[3] - B[1]), was = st.o.pts.length, t = st.tol, o = null;
    for (var i = 0; i < 4; i++) {        // on until the count of sides changes, so that a press is seen
      t = Math.max(0.6 * fine, Math.min(0.12 * diag, t * f)); o = P.fit(C, t, fine);
      if (o.pts.length !== was) break;
    }
    if (st.hist.length) st.msg = 'Fitted again from the photo. Undo brings your own changes back.';
    keep(); st.tol = t; st.o = o; st.turns = []; st.own = false; st.ref = copy(o); st.sel = -1;
  }
  function brush(b) { st.brush = b; st.adding = st.holing = st.ring = false; st.sel = -1; if (!b && st.loose.length) { st.loose = []; st.msg = 'What was yellow did not touch the object, so it is left out.'; } }
  function keepModel() {      // the flat part goes to My 3D model, and Photo to its first screen
    if (!M.state().p.depth) { M.state().sel = 'all'; st.msg = 'Type the depth first: measure it on the object.'; fresh(); $('pmD').focus(); return false; }
    if (!M.save()) { st.msg = 'This browser did not let the app keep the model. It stays open here; Cancel closes it.'; return false; }
    close(); place('photo'); kept(); return true;
  }
  var ACT = {
    phCancel: function () { close(); },
    phRemove: remove,
    phUndo: function () {
      var h = st.hist.pop(); if (!h) return;
      var was = JSON.parse(h.s); st.o = was.o; st.tol = was.tol; st.holes = was.holes; st.turns = was.turns; st.own = was.own; st.ref = was.ref; st.loose = was.loose; st.sel = -1; if (st.loose.length && !st.brush) st.brush = 'add';
      if (h.obj !== st.obj) { drop(st.obj); st.obj = h.obj; st.A = st.B = null; st.marked = false; $('phLen').value = ''; if (st.scan.objects.indexOf(h.obj) < 0) st.scan.objects.push(h.obj); }
    },
    phSimpler: function () { refit(1.6); },
    phMore: function () { refit(1 / 1.6); },
    phSquare: function () { keep(); if (st.own && fromNet()) st.obj = touch(st.obj, P.paint(st.scan, st.obj, [{ path: [[-99, -99]], r: 1 }], true, byHand()).touched); st.own = true; st.o = P.square(st.o); if (st.o.turn && st.o.turn.by) st.turns.push(st.o.turn); st.ref = copy(st.o); },       // squared up it is still the object that was found; what a hand changed before is remembered dot by dot
    phDrop: function () {
      var o = st.o, k = st.sel, n = o.pts.length; if (k < 0 || n <= 3) return;
      keep(); st.own = true; o.pts.splice(k, 1); o.sweep.splice(k, 1); o.sweep[(k - 1 + n - 1) % (n - 1)] = 0; st.sel = -1;
    },
    phPaint: function () { brush('add'); },
    phErase: function () { brush('erase'); },
    phStop: function () { brush(''); },
    phDraw: function () { brush(st.brush ? '' : 'add'); },
    phRetry: function () { if (st.again) st.again(); },
    phAdd: function () { st.adding = !st.adding; st.holing = false; st.sel = -1; },
    phHole: function () { st.holing = !st.holing; st.adding = false; st.sel = -1; },
    phWider: function () { var ob = P.wider(st.scan, st.obj, 1); if (ob) choose(ob, null, true); else st.msg = 'There is no wider find at this spot.'; },
    phLess: function () { var ob = P.wider(st.scan, st.obj, -1); if (ob) choose(ob, null, true); else st.msg = 'There is no narrower find at this spot.'; },
    phColor: function () {
      var ob = st.tap && P.part(st.scan, st.tap[0], st.tap[1]);
      if (ob) return choose(ob, null, false, true);
      st.msg = 'That colour gave no outline of its own.';
    },
    phBack: function () {
      st.msg = '';
      if (st.step === 'model') return go('build');
      if (st.step === 'build') return go('size');
      if (st.step === 'size') return go('correct');
      if (st.step === 'correct' && FULL) return go('kind');
      if (st.obj && st.obj.picked) { drop(st.obj); st.hist.forEach(function (h) { if (h.obj.picked) drop(h.obj); }); }   // a find from a tap is given up, so a new tap searches afresh
      return go('pick');
    },
    phNext: function () {
      if (st.step === 'correct') { st.sel = -1; if (FULL && st.way !== 'flat') return go('kind'); markers(); return go('size'); }
      if (st.step === 'model') {
        if (keepModel()) say('The 3D model is kept on this device, under My 3D model.', ''); return;
      }
      if (!(scale() > 0)) { st.msg = dist(st.A, st.B) > 2 ? 'Type the length between the two markers first.' : 'Move the two markers apart first.'; return; }
      st.msg = ''; return go('build');
    },
    ph2d: function () {
      var x = window.FEMSketch && window.FEMSketch.x, m = metres();
      close(); place('2d'); if (x && x.addOutline) x.addOutline(m);
    },
    ph3d: toModel,
    pmMesh: function () { if (keepModel()) meshFlat(); },
    phSkip: function () { if (st.skip) st.skip(); },
    phFlat: function () { st.way = 'flat'; go('correct'); },
    phFix: function () { st.way = 'full'; go('correct'); },
    phFull: toFull
  };
  function bind() {
    cv = $('phCv'); if (!cv || !P || !F || !M) return;
    g = cv.getContext('2d');
    $('phFile').addEventListener('change', onFile);
    Object.keys(ACT).forEach(function (id) { $(id).addEventListener('click', function () { if (!st || st.drag) return; st.msg = ''; if (st.step === 'model' && M.refused() && (id === 'phNext' || id === 'pmMesh')) return fresh(); ACT[id](); if (st) fresh(); }); });
    $('phReach').addEventListener('input', function () { if (st && st.brush) { st.reach = +$('phReach').value; st.ring = true; draw(); } }); $('phReach').addEventListener('change', function () { if (st && st.ring) { st.ring = false; draw(); } });
    ['phLen', 'phUnit'].forEach(function (id) { $(id).addEventListener('input', function () { if (st) { st.msg = ''; fresh(); } }); $(id).addEventListener('change', function () { if (st) draw(); }); });
    cv.addEventListener('pointerdown', down); cv.addEventListener('pointermove', move); cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', function (e) { if (st && !(st.drag && st.drag.id !== undefined && e.pointerId !== undefined && e.pointerId !== st.drag.id)) { st.drag = null; if (st.step === 'model') M.cancel(); draw(); } });
    cv.addEventListener('wheel', function (e) { if (!st || st.step !== 'model') return; var p = where(e); e.preventDefault(); M.wheel(p[0], p[1], Math.exp(-e.deltaY * 0.0015)); soon(); }, { passive: false });
    $('bModel3').addEventListener('click', again); $('bModelRm').addEventListener('click', remove); $('bModelMesh').addEventListener('click', meshFlat);
    if (FULL) {
      Array.prototype.forEach.call(document.querySelectorAll('[data-full]'), function (e) { e.hidden = false; });
      $('bFull3').addEventListener('click', function () { say('Opening the full 3D object...'); visit('#open'); }); $('bFullRm').addEventListener('click', function () { removeFull(['shape', 'about', 'mesh'], 'The full 3D object is removed from this device.'); });
      $('bFullMesh').addEventListener('click', function () { meshFull(false); });
      $('bHalf').addEventListener('click', function () { say('Opening the full 3D object...'); visit(''); }); $('bHalfRm').addEventListener('click', function () { removeFull(['photo', 'run'], 'The photo and what was built of it are removed from this device.'); });
      window.addEventListener('pageshow', function (e) { if (e.persisted) { hush(); kept(); again3(); } });      // back from the full 3D object, with the page as it was left
    }
    kept();
    window.addEventListener('resize', resize);
    if (window.ResizeObserver) new window.ResizeObserver(function () { if (st) resize(); }).observe($('phStage'));
    var x = window.FEMSketch && window.FEMSketch.x;
    if (x) x.photo = { home: home, hush: hush, open: open, close: close, state: function () { return st; }, view: view, resize: resize, leave: function (to) { location.href = to; } };
    if (FULL && /\/full3d\/(index\.html)?$/.test(location.pathname)) { location.replace('../'); return; }      // the kept copy of the app answered for the page beside it: back to where it belongs
    if (FULL) again3();
    /* left from Photo last time, or a phone that dropped the page while its camera was open: back to it, unless a link names something else */
    try { if (x && !/^#./.test(location.hash) && x.places() === '2d' && localStorage.getItem('femmobile.place') === 'photo') x.go('photo'); } catch (e) { /* the sketch it is */ }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();
})();
