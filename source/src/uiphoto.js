/* FEM Sketch: start a sketch from a photo. The picture is read on this device and never sent anywhere.
   Steps: add a photo -> pick the object (only when the photo shows none or more than one) -> check the outline by hand
   -> give one known length -> choose what to build. The search and the fitting are in source/photo/outline.js (FEMPhoto);
   this file is only the screen for it. The finished outline goes to the 2D sketch through FEMSketch.x.addOutline. */
(function () {
  'use strict';
  var P = window.FEMPhoto, hyp = Math.hypot, PI = Math.PI;
  function $(id) { return document.getElementById(id); }
  var MAXSIDE = 1280;          // a photo is made this small before the search: enough for an outline, and light on a phone's memory
  var COLORS = ['#ff2d95', '#00b7ff', '#ffb400', '#2fd07a', '#b388ff', '#ff7043', '#26c6da', '#d4e157'];
  var TITLE = { busy: 'Add photo', pick: 'Pick the object', correct: 'Check the outline', size: 'Give one length', build: 'Build it as' };
  var UNIT = { mm: 0.001, cm: 0.01, m: 1 };
  var st = null;               // the flow while it is open
  var cv, g, cw = 320, ch = 320, dpr = 1, view = { k: 1, ox: 0, oy: 0 };

  /* ---------- picture and screen ---------- */
  function toScr(p) { return [view.ox + p[0] * view.k, view.oy + p[1] * view.k]; }
  function toPic(x, y) { return [Math.max(0, Math.min(st.W, (x - view.ox) / view.k)), Math.max(0, Math.min(st.H, (y - view.oy) / view.k))]; }
  function resize() {
    if (!st || !st.W) { draw(); return; }
    var r = cv.getBoundingClientRect(); cw = r.width > 1 ? r.width : 320; ch = r.height > 1 ? r.height : 320;
    dpr = Math.min(3, window.devicePixelRatio || 1);
    var pw = Math.round(cw * dpr), ph = Math.round(ch * dpr);
    if (cv.width !== pw) cv.width = pw;
    if (cv.height !== ph) cv.height = ph;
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
    var job = st = { step: 'busy' }; $('photo').hidden = false; fresh();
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
      setTimeout(function () { if (st === job) open(img, c); }, 30);      // the busy line shows before the search starts
    }).catch(function () { if (st === job) { close(); say('That file could not be read as a picture.'); } });
  }
  function say(msg) { var x = window.FEMSketch && window.FEMSketch.x; if (x && x.toast) x.toast(msg, null, null, 'warn', 5000); }
  /* img = { data, width, height }; pic = something to draw as the backdrop (a canvas), or nothing */
  function open(img, pic) {
    st = { step: 'pick', W: img.width, H: img.height, pic: pic || null, scan: P.scan(img), obj: null, tap: null, o: null, hist: [], sel: -1, drag: null, tol: 0, A: null, B: null, msg: '', len: '', unit: 'm' };
    $('photo').hidden = false; $('phLen').value = ''; $('phUnit').value = 'm';
    cv = $('phCv'); g = cv.getContext('2d');
    var mid = st.scan.objects.length ? null : P.at(st.scan, st.W / 2, st.H / 2);   // nothing stood out: most photos have the object in the middle
    if (mid) { choose(mid, null); st.msg = 'This is what lies in the middle of the photo. If it is not your object, go Back and tap your object.'; sync(); }
    else if (st.scan.objects.length === 1) choose(st.scan.objects[0], null); else go('pick');
    resize();
  }
  function close() { st = null; $('photo').hidden = true; }
  function choose(obj, tap, more) {   // more: the same object grown or joined, so Undo leads back to what it was
    if (more) keep(); else st.hist = [];
    st.obj = obj; st.tap = tap; st.o = copy(obj.outline); st.tol = obj.tol; st.sel = -1; st.msg = ''; st.adding = false;
    st.A = st.B = null; st.marked = false; $('phLen').value = ''; go('correct');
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
  function go(step) { st.step = step; if (step !== 'build') st.msg3 = ''; if (step !== 'correct') st.adding = false; fresh(); }
  /* the panel's height changes with its words and buttons, and the picture takes what is left: measure again after each change */
  function fresh() { sync(); resize(); }

  /* ---------- what the panel says ---------- */
  function fmt(v) { return v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v >= 1 ? v.toFixed(2) : v.toFixed(3); }
  function scale() {
    var v = parseFloat(String($('phLen').value).replace(',', '.')), d = dist(st.A, st.B);
    return v > 0 && isFinite(v) && d > 2 ? v * UNIT[$('phUnit').value] / d : 0;
  }
  function metres() { return P.toMetres(st.o, scale()); }
  function sync() {
    var s = st.step, n = st.scan ? st.scan.objects.length : 0, o = st.o, hint = '', note = '';
    $('phTitle').textContent = TITLE[s];
    if (s === 'busy') hint = 'Looking for the object in the photo...';
    if (s === 'pick') hint = n > 1 ? 'This photo shows ' + n + ' objects. Tap the one to use.' : n === 1 ? 'Tap the object to use, or another spot to look for an object there.' : 'No object stood out in this photo. Tap the object to look for it there.';
    if (s === 'correct') {
      hint = st.adding ? 'Tap another part of the object, such as a lid or a base, to add it to the outline.' : (st.obj.grown ? 'If the outline misses a part, such as a lid or a base, press Add a part and tap it. ' : '') + 'Drag a corner to move it. Drag the small dot on a side to bend or straighten it, or tap that dot to add a corner.';
      note = o.pts.length + ' sides, ' + arcsIn(o) + (arcsIn(o) === 1 ? ' arc.' : ' arcs.');
      if (st.obj.cut) note += ' The edge of the photo cuts this object.';
      if (st.obj.holes) note += ' ' + (st.obj.holes === 1 ? 'A hole was seen; it is' : st.obj.holes + ' holes were seen; they are') + ' not taken into the outline.';
    }
    if (s === 'size') hint = 'Drag the two markers onto a length you know, then type that length. It sets the size in both directions, so the photo should be taken straight on.';
    if (s === 'build') {
      var m = metres(), S = P.sample(m, 64), x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      S.forEach(function (p) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; });
      hint = 'The outline is ' + fmt(x1 - x0) + ' m wide and ' + fmt(y1 - y0) + ' m high.';
      var ring = m.pts.length === 2 && Math.abs(Math.abs(m.sweep[0]) - PI) < 1e-6 && Math.abs(m.sweep[0] - m.sweep[1]) < 1e-6;
      note = st.msg3 || 'In the 2D sketch it becomes ' + (ring ? 'one ring' : 'a frame of ' + m.pts.length + ' members') + ' along its edge, ready for supports and loads. It is not a filled plate.';
    }
    if (st.msg) note = st.msg;
    $('phHint').textContent = hint;
    $('phNote').textContent = note; $('phNote').hidden = !note; $('phNote').classList.toggle('warn', !!st.msg || !!st.msg3);
    $('phTools').hidden = s !== 'correct';
    $('phSize').hidden = s !== 'size';
    $('phBuild').hidden = s !== 'build';
    $('phBack').hidden = s === 'busy' || s === 'pick';
    $('phOther').hidden = !(s === 'pick' || s === 'correct');
    $('phNext').hidden = !(s === 'correct' || s === 'size');
    if (s === 'correct') {
      $('phUndo').disabled = !st.hist.length;
      $('phDrop').disabled = !(st.sel >= 0 && o.pts.length > 3);
      $('phColor').hidden = !st.tap;
      var gr = st.obj.grown;
      $('phAdd').textContent = st.adding ? 'Stop adding' : 'Add a part';
      $('phWider').hidden = !(gr && gr.k < gr.n - 1);
      $('phLess').hidden = !(gr && gr.k > 0);
    }
  }

  /* ---------- drawing ---------- */
  function backdrop() {
    g.fillStyle = '#14171c'; g.fillRect(view.ox, view.oy, st.W * view.k, st.H * view.k);
    if (st.pic) { try { g.drawImage(st.pic, view.ox, view.oy, st.W * view.k, st.H * view.k); } catch (err) { /* the picture stays hidden, the outline still shows */ } }
  }
  function trace(o) {
    var S = P.sample(o, 72); g.beginPath();
    S.forEach(function (p, i) { var s = toScr(p); if (i) g.lineTo(s[0], s[1]); else g.moveTo(s[0], s[1]); });
    g.closePath();
  }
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
    trace(o); g.fillStyle = 'rgba(255,45,149,.14)'; g.fill(); line2(o, COLORS[0], s === 'correct' ? 2.5 : 2);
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
  function keep() { st.hist.push({ s: JSON.stringify({ o: st.o, tol: st.tol }), obj: st.obj }); if (st.hist.length > 40) st.hist.shift(); }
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
  function down(e) {
    if (!st || st.step === 'busy' || st.drag) return;
    var p = where(e); e.preventDefault();
    st.drag = { x: p[0], y: p[1], x0: p[0], y0: p[1], moved: false, h: st.step === 'correct' && st.adding ? null : grab(p[0], p[1]), id: e.pointerId };
    try { if (cv.setPointerCapture && e.pointerId !== undefined) cv.setPointerCapture(e.pointerId); } catch (err) { /* not every browser holds a finger for a canvas */ }
  }
  function move(e) {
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
    var d = st && st.drag; if (!d || (e.pointerId !== undefined && d.id !== undefined && e.pointerId !== d.id)) return;
    st.drag = null; var h = d.h, o = st.o;
    if (!d.moved) {
      if (st.step === 'pick') return tapPick(d.x0, d.y0);
      if (st.step === 'correct' && st.adding) return addPart(d.x0, d.y0);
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

  /* ---------- buttons ---------- */
  function refit(f) {
    var C = st.obj.contour, fine = st.scan.work ? st.scan.work.p.f : 1, B = st.obj.box, diag = hyp(B[2] - B[0], B[3] - B[1]), was = st.o.pts.length, t = st.tol, o = null;
    for (var i = 0; i < 4; i++) {        // on until the count of sides changes, so that a press is seen
      t = Math.max(0.6 * fine, Math.min(0.12 * diag, t * f)); o = P.fit(C, t, fine);
      if (o.pts.length !== was) break;
    }
    if (st.hist.length) st.msg = 'Fitted again from the photo. Undo brings your own changes back.';
    keep(); st.tol = t; st.o = o; st.sel = -1;
  }
  var ACT = {
    phCancel: function () { close(); },
    phUndo: function () {
      var h = st.hist.pop(); if (!h) return;
      var was = JSON.parse(h.s); st.o = was.o; st.tol = was.tol; st.sel = -1;
      if (h.obj !== st.obj) { drop(st.obj); st.obj = h.obj; st.A = st.B = null; st.marked = false; if (st.scan.objects.indexOf(h.obj) < 0) st.scan.objects.push(h.obj); }
    },
    phSimpler: function () { refit(1.6); },
    phMore: function () { refit(1 / 1.6); },
    phSquare: function () { keep(); st.o = P.square(st.o); },
    phDrop: function () {
      var o = st.o, k = st.sel, n = o.pts.length; if (k < 0 || n <= 3) return;
      keep(); o.pts.splice(k, 1); o.sweep.splice(k, 1); o.sweep[(k - 1 + n - 1) % (n - 1)] = 0; st.sel = -1;
    },
    phAdd: function () { st.adding = !st.adding; st.sel = -1; },
    phWider: function () { var ob = P.wider(st.scan, st.obj, 1); if (ob) choose(ob, null, true); else st.msg = 'There is no wider find at this spot.'; },
    phLess: function () { var ob = P.wider(st.scan, st.obj, -1); if (ob) choose(ob, null, true); else st.msg = 'There is no narrower find at this spot.'; },
    phColor: function () {
      var ob = st.tap && P.part(st.scan, st.tap[0], st.tap[1]);
      if (ob) return choose(ob, null);
      st.msg = 'That colour gave no outline of its own.';
    },
    phBack: function () {
      st.msg = '';
      if (st.step === 'build') return go('size');
      if (st.step === 'size') return go('correct');
      if (st.obj && st.obj.picked) { drop(st.obj); st.hist.forEach(function (h) { if (h.obj.picked) drop(h.obj); }); }   // a find from a tap is given up, so a new tap searches afresh
      return go('pick');
    },
    phNext: function () {
      if (st.step === 'correct') { st.sel = -1; markers(); return go('size'); }
      if (!(scale() > 0)) { st.msg = dist(st.A, st.B) > 2 ? 'Type the length between the two markers first.' : 'Move the two markers apart first.'; return; }
      st.msg = ''; return go('build');
    },
    ph2d: function () {
      var x = window.FEMSketch && window.FEMSketch.x, m = metres();
      close(); if (x && x.addOutline) x.addOutline(m);
    },
    ph3d: function () { st.msg3 = 'A 3D solid from a photo is not built yet. It needs one more size from you, a depth or a turn round an axis, and a solid mesh of this outline. For now, choose the 2D sketch.'; }
  };
  function bind() {
    cv = $('phCv'); if (!cv || !P) return;
    g = cv.getContext('2d');
    $('phFile').addEventListener('change', onFile);
    Object.keys(ACT).forEach(function (id) { $(id).addEventListener('click', function () { if (!st || st.drag) return; st.msg = ''; ACT[id](); if (st) fresh(); }); });
    ['phLen', 'phUnit'].forEach(function (id) { $(id).addEventListener('input', function () { if (st) { st.msg = ''; fresh(); } }); $(id).addEventListener('change', function () { if (st) draw(); }); });
    cv.addEventListener('pointerdown', down); cv.addEventListener('pointermove', move); cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', function () { if (st) { st.drag = null; draw(); } });
    window.addEventListener('resize', resize);
    if (window.ResizeObserver) new window.ResizeObserver(function () { if (st) resize(); }).observe($('phStage'));
    var x = window.FEMSketch && window.FEMSketch.x;
    if (x) x.photo = { open: open, close: close, state: function () { return st; }, view: view, resize: resize };
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();
})();
