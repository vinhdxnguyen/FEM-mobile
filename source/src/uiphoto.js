/* FEM Sketch: Photo, the place beside the 2D sketch and 3D. The picture is read on this device and never sent anywhere.
   It opens on Add photo and the models kept last (#phHome). Steps: add a photo -> the object is found -> choose a flat part or a full 3D object.
   Flat part: check the outline by hand -> give one known length -> choose what to build: a 3D model or a 2D sketch. The outline goes to the 2D sketch
   through FEMSketch.x.addOutline, or with its holes into a solid (source/photo/solid.js) that uimodel.js (FEMModelUI) shows on this same screen, where its sizes are typed.
   Full 3D object: the cut-out goes into a store on the device (FEMKept, full3d/keep.js), and the page in full3d/ takes it from there.
   The object is found by a small trained network (full3d/cut.js), and its edge by the search in source/photo/outline.js (FEMPhoto), which also works alone
   where the network cannot be had. The version of the app that is one single file has no folder beside it: there is only the flat part, found by the search alone. */
(function () {
  'use strict';
  var P = window.FEMPhoto, F = window.FEMSolid, M = window.FEMModelUI, hyp = Math.hypot, PI = Math.PI;
  function $(id) { return document.getElementById(id); }
  var K = window.FEMKept, FULL = window.__PWA__ && K ? 'full3d/' : '';      // the folder with the full 3D object, beside the page
  var MAXSIDE = 1280;          // a photo is made this small before the search: enough for an outline, and light on a phone's memory
  var COLORS = ['#ff2d95', '#00b7ff', '#ffb400', '#2fd07a', '#b388ff', '#ff7043', '#26c6da', '#d4e157'];
  var TITLE = { busy: 'Add photo', pick: 'Pick the object', kind: 'Your object', correct: 'Check the outline', size: 'Give one length', build: 'Build it as', model: 'Your 3D model' };
  var HOLE = '#00b7ff';
  var UNIT = { mm: 0.001, cm: 0.01, m: 1 };
  var st = null;               // the flow while it is open
  var cv, g, cw = 320, ch = 320, dpr = 1, view = { k: 1, ox: 0, oy: 0 };

  /* ---------- picture and screen ---------- */
  function toScr(p) { return [view.ox + p[0] * view.k, view.oy + p[1] * view.k]; }
  function toPic(x, y) { return [Math.max(0, Math.min(st.W, (x - view.ox) / view.k)), Math.max(0, Math.min(st.H, (y - view.oy) / view.k))]; }
  function resize() {
    if (!st || st.step === 'busy') { draw(); return; }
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
    if (window.createImageBitmap) return window.createImageBitmap(file, { imageOrientation: 'from-image' }).catch(viaImg);   // the photo the way it was held
    return viaImg();
  }
  function onFile(e) {
    var f = e.target.files && e.target.files[0]; e.target.value = '';
    if (!f) return;
    var job = st = { step: 'busy' }; hush(); $('photo').hidden = false; fresh();
    decode(f).then(function (src) {
      if (st !== job) { if (src.close) src.close(); return; }      // cancelled, or another photo was chosen meanwhile
      var W = src.naturalWidth || src.width, H = src.naturalHeight || src.height;
      if (!(W > 0 && H > 0)) throw new Error('empty picture');
      var k = Math.min(1, MAXSIDE / Math.max(W, H)), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(W * k)); c.height = Math.max(1, Math.round(H * k));
      var x = c.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.drawImage(src, 0, 0, c.width, c.height);
      if (src.close) src.close();
      if (src.blobUrl) URL.revokeObjectURL(src.blobUrl);
      var img = x.getImageData(0, 0, c.width, c.height);
      return find(job, img, c).then(function (cut) { setTimeout(function () { if (st === job) open(img, c, cut, job); }, 30); });      // the busy line shows before the search starts
    }).catch(function () { if (st === job) { close(); say('That file could not be read as a picture.', 'warn'); } });
  }
  /* Where the object is, roughly: { m, w, h }, w x h numbers from 0 to 1 over the whole picture. From the picture itself where it is cut out already, and
     otherwise from the trained network, which works away from the page. Null where that cannot be had: then the search in outline.js finds it alone. */
  function find(job, img, c) {
    var n = img.width * img.height, D = img.data, clear = 0, i, side = 320; for (i = 0; i < n; i++) if (D[4 * i + 3] < 20) clear++;
    if (clear > 0.02 * n) { var a = new Float32Array(n); for (i = 0; i < n; i++) a[i] = D[4 * i + 3] / 255; return Promise.resolve({ m: a, w: img.width, h: img.height }); }
    if (!FULL || !window.Worker) return Promise.resolve(null);
    var s = document.createElement('canvas'); s.width = s.height = side; var g2 = s.getContext('2d'); g2.imageSmoothingQuality = 'high'; g2.drawImage(c, 0, 0, side, side);
    return new Promise(function (ok) {
      var w = null; function over(v) { job.skip = null; if (w) w.terminate(); w = null; ok(v); }
      try { w = new window.Worker(FULL + 'cut.js', { type: 'module' }); } catch (e) { return over(null); }
      job.skip = function () { over(null); }; job.first = !flag('finder');
      w.onmessage = function (e) {
        var d = e.data; if (d.m) return over({ m: d.m, w: side, h: side });
        if (d.bad) { job.lost = true; return over(null); }
        job.first = false; flag('finder', '1'); if (st === job) sync();       // everything is here, now it looks
      };
      w.onerror = function () { job.lost = true; over(null); };
      w.postMessage({ px: g2.getImageData(0, 0, side, side).data }); sync();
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
    st = { cut: cut || null, net: null, way: '', step: 'pick', W: img.width, H: img.height, pic: pic || null, scan: P.scan(img), obj: null, tap: null, o: null, holes: [], turns: [], hist: [], sel: -1, drag: null, tol: 0, A: null, B: null, msg: '', len: '', unit: 'm' };
    $('photo').hidden = false; $('phLen').value = ''; $('phUnit').value = 'm';
    cv = $('phCv'); g = cv.getContext('2d');
    st.net = cut ? P.cutout(st.scan, cut.m, cut.w, cut.h) : null; var lost = job && job.lost ? 'The tool that finds objects could not be loaded, so the app looked for the outline by itself.' : '';
    if (st.net) { choose(st.net, null); return resize(); }
    var mid = st.scan.objects.length ? null : P.at(st.scan, st.W / 2, st.H / 2);   // nothing stood out: most photos have the object in the middle
    if (mid) { choose(mid, null); st.msg = 'This is what lies in the middle of the photo. If it is not your object, go Back and tap your object.'; }
    else if (st.scan.objects.length === 1) { choose(st.scan.objects[0], null); st.msg = lost; } else { go('pick'); st.msg = lost; }
    fresh();
  }
  function close() { if (st && st.skip) st.skip(); st = null; if (M) M.stop(); $('photo').hidden = true; }
  function choose(obj, tap, more, stay) {   // more: the same object grown or joined, so Undo leads back to what it was; stay: the outline is being checked already
    if (more) keep(); else st.hist = [];
    st.obj = obj; st.tap = tap; st.o = copy(obj.outline); st.tol = obj.tol; st.sel = -1; st.msg = ''; st.adding = st.holing = false; if (!more) st.made = null;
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
  function go(step) { st.step = step; if (step !== 'build') st.msg3 = ''; if (step !== 'correct') st.adding = st.holing = false; if (step !== 'model') M.stop(); fresh(); $('phPanel').scrollTop = 0; }
  /* the panel's height changes with its words and buttons, and the picture takes what is left: measure again after each change */
  function fresh() { sync(); resize(); }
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
    if (s === 'busy') hint = st.leaving ? 'Opening the full 3D object...' : st.first ? 'Getting the tool that finds the object, about 20 MB. It stays on this device for the next photos.' : 'Looking for the object in the photo...';
    if (s === 'kind') hint = 'What should it become?' + (st.msg ? '' : ' If this is not your object, go Back and tap it.');
    if (s === 'pick') hint = n > 1 ? 'This photo shows ' + n + ' objects. Tap the one to use.' : n === 1 ? 'Tap the object to use, or another spot to look for an object there.' : 'No object stood out in this photo. Tap the object to look for it there.';
    if (s === 'correct') {
      hint = st.holing ? 'Tap a hole of the object to take it in. A tap on a hole that is marked leaves it out.' : st.adding ? 'Tap another part of the object, such as a lid or a base, to add it to the outline.' : (st.obj.grown ? 'If the outline misses a part, such as a lid or a base, press Add a part and tap it. ' : '') + 'Drag a corner to move it. Drag the small dot on a side to bend or straighten it, or tap that dot to add a corner.';
      note = o.pts.length + ' sides, ' + arcsIn(o) + (arcsIn(o) === 1 ? ' arc.' : ' arcs.');
      if (st.obj.cut) note += ' The edge of the photo cuts this object.';
      if (st.holes.length) {
        var on = holesOn().length;
        note += ' ' + (on === st.holes.length ? (on === 1 ? '1 hole' : on + ' holes') : on + ' of ' + st.holes.length + ' holes') + ' marked in blue for the 3D model. Tap one to leave it out or take it in again.';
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
    $('phNote').textContent = note; $('phNote').hidden = !note; $('phNote').classList.toggle('warn', !!st.msg || !!st.msg3 || (s === 'model' && said[1]));
    $('phTools').hidden = s !== 'correct';
    $('phKind').hidden = s !== 'kind'; $('phSkip').hidden = !(s === 'busy' && st.skip);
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
      $('phColor').hidden = !st.tap;
      var gr = st.obj.grown;
      $('phAdd').textContent = st.adding ? 'Stop adding' : 'Add a part';
      $('phHole').textContent = st.holing ? 'Stop holes' : 'Add a hole';
      $('phWider').hidden = !(gr && gr.k < gr.n - 1);
      $('phLess').hidden = !(gr && gr.k > 0);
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
    if (!o || s === 'pick' || s === 'busy') return;
    g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(view.ox, view.oy, st.W * view.k, st.H * view.k);
    trace(o); holesOn().forEach(function (h) { lay(shown(h)); }); g.fillStyle = 'rgba(255,45,149,.14)'; g.fill('evenodd'); line2(o, COLORS[0], s === 'correct' ? 2.5 : 2);
    st.holes.forEach(function (h) {     // taken in: blue all round; left out: a thin broken line
      if (h.on) { line2(shown(h), HOLE, 2.5); return; }
      if (s !== 'correct') return;
      trace(shown(h)); if (g.setLineDash) g.setLineDash([5, 5]); g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 1.5; g.stroke(); if (g.setLineDash) g.setLineDash([]);
    });
    if (s === 'correct') {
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
    if (st.step === 'busy') return;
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
  function keep() { st.hist.push({ s: JSON.stringify({ o: st.o, tol: st.tol, holes: st.holes, turns: st.turns }), obj: st.obj }); if (st.hist.length > 40) st.hist.shift(); }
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
    st.drag = { x: p[0], y: p[1], x0: p[0], y0: p[1], moved: false, h: st.step === 'correct' && (st.adding || st.holing) ? null : grab(p[0], p[1]), id: e.pointerId };
    try { if (cv.setPointerCapture && e.pointerId !== undefined) cv.setPointerCapture(e.pointerId); } catch (err) { /* not every browser holds a finger for a canvas */ }
  }
  function move(e) {
    if (st && st.step === 'model') { var at = where(e); if (M.move(e.pointerId, at[0], at[1])) { e.preventDefault(); soon(); } return; }
    var d = st && st.drag; if (!d || (e.pointerId !== undefined && d.id !== undefined && e.pointerId !== d.id)) return;
    var p = where(e), h = d.h; e.preventDefault();
    d.x = p[0]; d.y = p[1];
    if (!d.moved && hyp(p[0] - d.x0, p[1] - d.y0) > 6) { d.moved = !!h; if (h && h.kind !== 'mark') { keep(); st.sel = -1; } }
    if (!d.moved) return;
    var q = toPic(p[0], p[1]);
    if (h.kind === 'pt') st.o.pts[h.k] = q; else if (h.kind === 'mid') bend(h.k, q); else { st[h.k] = snapMark(q); st.marked = true; }
    draw();
  }
  function up(e) {
    if (st && st.step === 'model') { if (M.up(e.pointerId)) redo(); return; }
    var d = st && st.drag; if (!d || (e.pointerId !== undefined && d.id !== undefined && e.pointerId !== d.id)) return;
    st.drag = null; var h = d.h, o = st.o;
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
        keep(); var m = midOf(o, h.k), sw = o.sweep[h.k];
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
  function drop(ob) { var i = st.scan.objects.indexOf(ob); if (i >= 0) st.scan.objects.splice(i, 1); }
  /* A further part of the object, found at a tapped spot and joined to the outline. */
  function addPart(x, y) {
    if (x < view.ox || y < view.oy || x > view.ox + st.W * view.k || y > view.oy + st.H * view.k) return;
    var q = toPic(x, y), had = st.scan.objects.length, ob = P.at(st.scan, q[0], q[1]), whole = ob && ob !== st.obj ? P.join(st.scan, st.obj, ob) : null, msg;
    if (!ob) msg = 'Nothing was found at that spot. Tap the middle of an evenly coloured part.';
    else if (ob === st.obj) msg = 'That spot is already inside the outline.';
    else if (!whole) { msg = 'That part lies too far from the outline. Tap a part that lies against it or close to it.'; if (st.scan.objects.length > had) drop(ob); }
    else { choose(whole, null, true); msg = (whole.bridged ? 'Part added, joined straight across the gap. ' : 'Part added. ') + 'Tap another part, or go on with Stop adding. Undo takes it off again.'; }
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
  /* The photo with how much of each dot belongs to the object, no larger than the network can use. Without a change by hand that is what the finder said, dot by
     dot. Where the outline or its holes were changed by hand, and close to there, the outline as it is now counts. */
  function cutOut() {
    var k = Math.min(1, 1024 / Math.max(st.W, st.H)), w = Math.max(1, Math.round(st.W * k)), h = Math.max(1, Math.round(st.H * k)), n = w * h, i, x, y, c = document.createElement('canvas'); c.width = w; c.height = h;
    var x2 = c.getContext('2d'), net = st.net && st.obj === st.net, D, A = null, B = null, m = st.cut;
    x2.setTransform(1, 0, 0, 1, 0, 0); x2.drawImage(st.pic, 0, 0, w, h); D = x2.getImageData(0, 0, w, h);
    function painted(o, holes) {     // the inside of an outline without its holes
      x2.setTransform(1, 0, 0, 1, 0, 0); x2.clearRect(0, 0, w, h); x2.fillStyle = x2.strokeStyle = '#000'; x2.beginPath();
      [o].concat(holes).forEach(function (o) { P.sample(o, 96).forEach(function (p, j) { if (j) x2.lineTo(p[0] * k, p[1] * k); else x2.moveTo(p[0] * k, p[1] * k); }); x2.closePath(); });
      x2.fill('evenodd'); return x2.getImageData(0, 0, w, h).data;
    }
    function wider(M, r) {      // within r dots to each side of a dot that is on
      var O = new Uint8Array(n), S = new Uint8Array(n), a, b;
      for (b = 0; b < h; b++) for (a = 0, i = -1e9; a < w + r; a++) { if (a < w && M[b * w + a]) i = a; if (a >= r && a - i <= 2 * r) S[b * w + a - r] = 1; }
      for (a = 0; a < w; a++) for (b = 0, i = -1e9; b < h + r; b++) { if (b < h && S[b * w + a]) i = b; if (b >= r && b - i <= 2 * r) O[(b - r) * w + a] = 1; }
      return O;
    }
    /* a hole that the search saw and the finder did not */
    function missed(q) { var c = F.middle(q.o); return m.m[Math.min(m.h - 1, Math.floor(c[1] / st.H * m.h)) * m.w + Math.min(m.w - 1, Math.floor(c[0] / st.W * m.w))] > 0.5; }
    var rings = net ? holesOf(st.net) : [], rim = net ? Math.ceil(1.2 * st.net.tol * k) : 0;
    if (!net || st.hist.length || rings.some(missed)) A = painted(st.o, holesOn().map(shown));
    if (net && A) {
      var was = painted(st.net.outline, rings.filter(function (q) { return !missed(q); }).map(function (q) { return q.o; })), N = new Uint8Array(n); B = new Uint8Array(n);
      for (i = 0; i < n; i++) { N[i] = A[4 * i + 3] > 127 ? 1 : 0; B[i] = N[i] !== (was[4 * i + 3] > 127 ? 1 : 0) ? 1 : 0; }
      B = wider(B, rim); N = wider(N, rim); for (i = 0; i < n; i++) if (!N[i]) B[i] = 1;       // and well outside of the outline nothing is left of what was cut off
    }
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      i = 4 * (y * w + x) + 3; if (A && !(B && !B[y * w + x])) { D.data[i] = A[i]; continue; }
      var u = Math.max(0, Math.min(m.w - 1.001, (x + 0.5) * m.w / w - 0.5)), v = Math.max(0, Math.min(m.h - 1.001, (y + 0.5) * m.h / h - 0.5)), a = Math.floor(u), b = Math.floor(v), fu = u - a, fv = v - b, o = b * m.w + a;
      D.data[i] = 255 * ((m.m[o] * (1 - fu) + m.m[o + 1] * fu) * (1 - fv) + (m.m[o + m.w] * (1 - fu) + m.m[o + m.w + 1] * fu) * fv);
    }
    function small(q) { return { pts: q.pts.map(function (p) { return [p[0] * k, p[1] * k]; }), sweep: q.sweep.slice() }; }
    return { px: D.data, w: w, h: h, made: Date.now(), outline: { o: small(st.o), tol: st.tol * k, holes: st.holes.map(function (q) { return { o: small(shown(q)), on: q.on, own: q.own }; }) } };
  }
  function toFull() {
    var job = st, d = cutOut(); st.step = 'busy'; st.leaving = true;
    return K.put('photo', d).then(function (ok) {
      function wanted() { if (st === job) return true; K.del('photo').then(kept); return false; }       // Cancel was pressed meanwhile
      if (!ok) { if (st !== job) return; st.leaving = false; go('kind'); st.msg = 'This browser did not let the app keep the photo for the next step. It works in a normal tab, not a private one, on a device with some free space.'; return fresh(); }
      return !wanted() ? null : visit('', wanted).then(function (gone) { if (st !== job) return; if (gone) { close(); kept(); } else { st.leaving = false; go('kind'); } });
    });
  }
  /* Back from the page of the full 3D object to correct the outline: the photo is still kept, with the cut-out and the outline as they were. */
  function again3() {
    var on = ''; try { on = sessionStorage.getItem('femmobile.full.fix'); sessionStorage.removeItem('femmobile.full.fix'); } catch (e) { /* then not */ }
    if (!on) return false;
    place('photo'); K.get('photo').then(function (d) {
      if (!d || st) return; var c = document.createElement('canvas'), n = d.w * d.h, m = new Float32Array(n), i, x2, img; c.width = d.w; c.height = d.h; x2 = c.getContext('2d'); img = x2.createImageData(d.w, d.h);
      for (i = 0; i < 4 * n; i++) if (i % 4 === 3) { m[i >> 2] = d.px[i] / 255; img.data[i] = 255; } else img.data[i] = d.px[i];
      x2.putImageData(img, 0, 0); open(img, c, { m: m, w: d.w, h: d.h }); if (!st.obj) return;
      if (st.net && d.outline) { st.o = d.outline.o; st.tol = d.outline.tol; st.holes = d.outline.holes; }
      st.way = 'full'; go('correct');
    });
    return true;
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
    keep(); st.tol = t; st.o = o; st.turns = []; st.sel = -1;
  }
  var ACT = {
    phCancel: function () { close(); },
    phRemove: remove,
    phUndo: function () {
      var h = st.hist.pop(); if (!h) return;
      var was = JSON.parse(h.s); st.o = was.o; st.tol = was.tol; st.holes = was.holes; st.turns = was.turns; st.sel = -1;
      if (h.obj !== st.obj) { drop(st.obj); st.obj = h.obj; st.A = st.B = null; st.marked = false; $('phLen').value = ''; if (st.scan.objects.indexOf(h.obj) < 0) st.scan.objects.push(h.obj); }
    },
    phSimpler: function () { refit(1.6); },
    phMore: function () { refit(1 / 1.6); },
    phSquare: function () { keep(); st.o = P.square(st.o); if (st.o.turn && st.o.turn.by) st.turns.push(st.o.turn); },
    phDrop: function () {
      var o = st.o, k = st.sel, n = o.pts.length; if (k < 0 || n <= 3) return;
      keep(); o.pts.splice(k, 1); o.sweep.splice(k, 1); o.sweep[(k - 1 + n - 1) % (n - 1)] = 0; st.sel = -1;
    },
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
      if (st.step === 'correct') { st.sel = -1; if (st.way === 'full') return go('kind'); markers(); return go('size'); }
      if (st.step === 'model') {
        if (!M.state().p.depth) { M.state().sel = 'all'; st.msg = 'Type the depth first: measure it on the object.'; fresh(); $('pmD').focus(); return; }
        if (!M.save()) { st.msg = 'This browser did not let the app keep the model. It stays open here; Cancel closes it.'; return; }
        close(); place('photo'); kept(); say('The 3D model is kept on this device, under My 3D model.', ''); return;
      }
      if (!(scale() > 0)) { st.msg = dist(st.A, st.B) > 2 ? 'Type the length between the two markers first.' : 'Move the two markers apart first.'; return; }
      st.msg = ''; return go('build');
    },
    ph2d: function () {
      var x = window.FEMSketch && window.FEMSketch.x, m = metres();
      close(); place('2d'); if (x && x.addOutline) x.addOutline(m);
    },
    ph3d: toModel,
    phSkip: function () { if (st.skip) st.skip(); },
    phFlat: function () { st.way = 'flat'; go('correct'); },
    phFix: function () { st.way = 'full'; go('correct'); },
    phFull: toFull
  };
  function bind() {
    cv = $('phCv'); if (!cv || !P || !F || !M) return;
    g = cv.getContext('2d');
    $('phFile').addEventListener('change', onFile);
    Object.keys(ACT).forEach(function (id) { $(id).addEventListener('click', function () { if (!st || st.drag) return; st.msg = ''; if (st.step === 'model' && M.refused() && id === 'phNext') return fresh(); ACT[id](); if (st) fresh(); }); });
    ['phLen', 'phUnit'].forEach(function (id) { $(id).addEventListener('input', function () { if (st) { st.msg = ''; fresh(); } }); $(id).addEventListener('change', function () { if (st) draw(); }); });
    cv.addEventListener('pointerdown', down); cv.addEventListener('pointermove', move); cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', function () { if (st) { st.drag = null; if (st.step === 'model') M.cancel(); draw(); } });
    cv.addEventListener('wheel', function (e) { if (!st || st.step !== 'model') return; var p = where(e); e.preventDefault(); M.wheel(p[0], p[1], Math.exp(-e.deltaY * 0.0015)); soon(); }, { passive: false });
    $('bModel3').addEventListener('click', again); $('bModelRm').addEventListener('click', remove);
    if (FULL) {
      Array.prototype.forEach.call(document.querySelectorAll('[data-full]'), function (e) { e.hidden = false; });
      $('bFull3').addEventListener('click', function () { say('Opening the full 3D object...'); visit('#open'); }); $('bFullRm').addEventListener('click', function () { removeFull(['shape', 'about'], 'The full 3D object is removed from this device.'); });
      $('bHalf').addEventListener('click', function () { say('Opening the full 3D object...'); visit(''); }); $('bHalfRm').addEventListener('click', function () { removeFull(['photo', 'run'], 'The photo and what was built of it are removed from this device.'); });
      window.addEventListener('pageshow', function (e) { if (e.persisted) { hush(); kept(); again3(); } });      // back from the full 3D object, with the page as it was left
    }
    kept();
    window.addEventListener('resize', resize);
    if (window.ResizeObserver) new window.ResizeObserver(function () { if (st) resize(); }).observe($('phStage'));
    var x = window.FEMSketch && window.FEMSketch.x;
    if (x) x.photo = { home: home, hush: hush, open: open, close: close, state: function () { return st; }, view: view, resize: resize, leave: function (to) { location.href = to; } };
    if (FULL && /\/full3d\/(index\.html)?$/.test(location.pathname)) { location.replace('../'); return; }      // the kept copy of the app answered for the page beside it: back to where it belongs
    if (FULL && again3()) return;
    /* left from Photo last time, or a phone that dropped the page while its camera was open: back to it, unless a link names something else */
    try { if (x && !/^#./.test(location.hash) && x.places() === '2d' && localStorage.getItem('femmobile.place') === 'photo') x.go('photo'); } catch (e) { /* the sketch it is */ }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();
})();
