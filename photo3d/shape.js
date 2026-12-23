/* Photo to 3D: shows the shape, stands it upright, measures it and lets the person change it by hand.
   Both test pages use it. The shape as it was built is never touched: what is kept beside it is the state, the list of what was chosen, and every earlier state for Undo.
   page: { store, busy(): is something being built, away(): the shape was taken away, say(text): a line for the report,
     cut(file, told): cuts the thing out of a second photo and gives { A, w, h, lens }, how solid each dot is and what P3DViews.lens found in the file; without it no second photo is offered } */
globalThis.P3DShape = function (page) {
  'use strict';
  var Z = globalThis.P3DSize, E = globalThis.P3DEdit, O = globalThis.P3DRound, W = globalThis.P3DViews, S = page.store, UNIT = { mm: 1, cm: 10, m: 1000 }, SIDE = ['depth', 'width', 'height'];
  function $(id) { return document.getElementById(id); }
  function show(id, on) { $(id).hidden = !on; }
  function range(id, name, lo, hi, step, tail) { return '<div class="row"><span>' + name + '</span><input type="range" id="' + id + '" min="' + lo + '" max="' + hi + '" step="' + step + '" aria-label="' + name + '">' + (tail || '') + '</div>'; }
  function told(id) { return '<output id="' + id + '"></output>'; }
  function picks(id, list, many) { return '<div class="pick' + (many ? ' ' + many : '') + '" id="' + id + '" role="group">' + list.map(function (x) { return '<button type="button" data-v="' + x[0] + '" aria-pressed="false">' + x[1] + '</button>'; }).join('') + '</div>'; }
  $('three').innerHTML = '<h2>3. The shape</h2><div id="stand"><div id="frame"><canvas id="view" role="img" aria-label="The 3D shape. Drag to turn it."></canvas><canvas id="marks" aria-hidden="true"></canvas>' +
    '<button type="button" class="over" id="undo" hidden>Undo</button><button type="button" class="over" id="first" hidden>Original</button><div id="wait" role="status" hidden>Working</div></div></div>' +
    '<p class="dim">Drag to turn it, pinch to make it larger.</p>' +
    '<dl id="sizes"><div><dt>Width</dt><dd id="width"></dd></div><div><dt>Height</dt><dd id="height"></dd></div><div><dt>Depth</dt><dd id="depth"></dd></div></dl>' +
    '<label for="long">One length you know</label><div class="known"><select id="which" aria-label="Which length"><option value="width">width</option><option value="height">height</option><option value="depth">depth</option></select><input id="long" type="text" inputmode="decimal" autocomplete="off" placeholder="length"><select id="unit" aria-label="Unit"><option>mm</option><option selected>cm</option><option>m</option></select></div>' +
    '<p class="dim" id="hint" role="status"></p><p class="dim" id="guess">One photo does not show how deep a thing is, so the depth and the hidden sides are guessed. On objects of known size the depth was up to 30% off, and more when the photo was taken straight from the front. Measure it and set it under Size.</p><p class="dim" id="better" hidden>With both photos the sides of objects of known size came out about 9% off, and at worst 25%, mostly too tall. Measure the side that matters and set it under Size.</p>' +
    '<p id="unsure" hidden>It is not clear how this shape stands. Please set it upright below, under Upright.</p>' +
    '<div id="second" hidden><h3>Add a photo from the side</h3><div id="pair" hidden><canvas id="pic0" width="240" height="240" role="img" aria-label="The outline in the first photo and the shape as it is seen from there"></canvas><canvas id="pic1" width="240" height="240" role="img" aria-label="The outline in the side photo and the shape as it is seen from there"></canvas></div><p class="dim" id="pairText"></p>' +
    '<div id="how"><p>The shape is then corrected to fit both photos, its depth above all.</p><ol><li>Leave the thing as it stands in the first photo.</li><li>Go round it, to the left or the right, until you look straight at its side.</li><li>Hold the phone about as high as before, with all of the thing in the picture, and do not crop the photo.</li></ol></div>' +
    '<input type="file" id="side" accept="image/*"><label class="btn" for="side" id="sidePick">Take or choose the side photo</label><p id="sideNote" role="status" hidden></p></div><p class="dim" id="noSecond" hidden>To add a photo from the side, build the shape from its photo once more.</p>' +
    '<h3>Change the shape</h3>' + picks('tabs', [['size', 'Size'], ['part', 'One part'], ['mirror', 'Mirror'], ['round', 'Round'], ['clean', 'Clean up'], ['up', 'Upright']], 'three') + '<p id="note" role="status" hidden></p>' +
    '<div id="p-size">' + ['Width', 'Height', 'Depth'].map(function (x) { var k = SIDE.indexOf(x.toLowerCase()); return range('w' + k, x, -2, 2, 0.02, '<input type="text" inputmode="decimal" autocomplete="off" id="t' + k + '" aria-label="' + x + ' as a number"><i id="u' + k + '"></i>'); }).join('') + '<p class="dim" id="sizeHelp"></p></div>' +
    '<div id="p-part" hidden>' + picks('dir', [['2', 'Height'], ['1', 'Width'], ['0', 'Depth']]) + range('pa', 'From', 0, 100, 1, told('oa')) + range('pb', 'To', 0, 100, 1, told('ob')) + range('pk', 'Length', -2, 2, 0.02, told('ok')) + '<p class="dim">The blue part gets longer or shorter, and the rest keeps its shape. For longer legs, set From and To so that the blue part covers the legs only.</p><button type="button" class="btn" id="more">Change another part</button></div>' +
    '<div id="p-mirror" hidden>' + picks('mir', [['0+', 'Front to back'], ['0-', 'Back to front'], ['1-', 'Left to right'], ['1+', 'Right to left'], ['', 'No mirror']], 'many') + range('pm', 'Middle', 10, 90, 0.5, told('om')) + '<p class="dim">Copies the good side onto the other one. Front is the side that the photo shows, and left and right are as in the photo. While you move Middle, the blue side is the one that is kept.</p></div>' +
    '<div id="p-round" hidden>' + picks('rk', [['2', 'Round, upright'], ['1', 'Round, sideways'], ['0', 'Round, to the front'], ['', 'Not round']], 'many') + '<p class="dim" id="roundHelp">For a cup, a bottle, a vase or a pipe. Every height becomes a true circle about one middle line, so the depth follows from the width.</p>' +
    '<div id="roundMore" hidden><p class="name">Inside</p>' + picks('re', [['s', 'Solid'], ['t', 'Open on top'], ['c', 'Hollow, closed'], ['b', 'Open below'], ['o', 'Open at both ends']], 'many') + '<div id="roundWall">' + range('rw', 'Wall', -2.5, 5, 0.05, '<input type="text" inputmode="decimal" autocomplete="off" id="tw" aria-label="Wall thickness as a number"><i id="uw"></i>') + '<p class="dim">A photo cannot show how thick a wall is, so type what you measure. With a length you know, the wall stays the same when you stretch the shape. Without one it is a part of the width of the round body.</p><p id="filled" hidden></p></div>' +
    '<div id="roundGrip"><p class="name">What sticks out</p>' + picks('rg', [['1', 'Keep the handle'], ['', 'Leave it off']]) + '</div>' +
    '<p class="name">Take the radius from</p>' + picks('rf', [['both', 'Both sides'], ['-', 'Left side'], ['+', 'Right side']]) + '<div id="roundMid">' + range('rm', 'Middle', -30, 30, 0.5, told('orm')) + '</div><p class="dim">If one side came out wrong, take the other one. Then you can also move the blue middle line to the middle of the thing.</p></div></div>' +
    '<div id="p-clean" hidden>' + range('cs', 'Smooth', 0, 10, 1, told('os')) + range('ct', 'Thin bits', 0, 10, 0.5, told('ot')) + range('cf', 'Holes', 0, 10, 0.5, told('of')) + '<p class="dim">Smooth takes the roughness off. Thin bits takes away what is thinner than this, legs and handles too. Holes fills holes and gaps that are narrower than this. Both are measured before you stretch the shape.</p></div>' +
    '<div id="p-up" hidden>' + range('tilt', 'Tilt', -45, 90, 0.5) + range('lean', 'Lean', -45, 45, 0.5) + range('turn', 'Turn', -90, 90, 1) + '<button type="button" class="btn" id="auto">Set it upright for me</button></div>' +
    '<div class="two"><button type="button" class="btn" id="plain">Without colours</button><button type="button" class="btn" id="save">Save as STL (mm)</button></div><button type="button" class="btn" id="away">Remove this shape from the phone</button>';
  $('gone').innerHTML = '<p>The shape is removed. The network stays on this phone for the next photo.</p><button type="button" class="btn" id="back">Undo</button>';

  /* ---------- the state ---------- */
  var shape = null, now = null, last = null, past = [], tab = 'size', up = null, sizes = null, base = null, colours = true, gone = null, working = false, draft = false, sure = true, seen = null;
  function copy(o) { return JSON.parse(JSON.stringify(o)); }
  function none() { return { thin: 0, fill: 0, mirror: null, smooth: 0, parts: [], whole: [1, 1, 1], round: null, fit: null }; }
  function full(s) { s = copy(s); s.ch = Object.assign(none(), s.ch); return s; }   // a state that was kept before a change was added here
  function changed(c) { return JSON.stringify(trim(c)) !== JSON.stringify(none()); }
  function trim(c) { c = copy(c); c.parts = c.parts.filter(function (p) { return p.by !== 1 && p.b > p.a; }); return c; }
  function anew(c) { return !!(c.thin || c.fill || c.mirror || c.smooth); }   // these need a new surface; smoothing too, because it would fold the small triangles of a rough one
  function steps(c) { return JSON.stringify([c.thin, c.fill, c.mirror, c.smooth > 0]); }
  function same(a, b) { function k(s) { return JSON.stringify([s.pose, s.known, s.hand, trim(s.ch)]); } return k(a) === k(b); }   // the same shape: a part that is chosen and not stretched counts for nothing
  function part() { var l = now.ch.parts; if (!l.length) l.push({ k: 2, a: 0, b: 0.5, by: 1 }); return l[l.length - 1]; }

  /* From the built shape to the one on the screen, step by step; a step is only done again when something before it or in it changed. */
  var A = {}, B = {}, D = {}, C = {}, F = {}, photos = [];
  /* The shape as it was built, or as corrected by a second photo. That was done on the shape as it stood upright then, so it is turned there and back. */
  function built() {
    var f = now.ch.fit; if (!f || !W) return shape; if (F.of !== shape || F.id !== f.id) { var m = f.m; F = { of: shape, id: f.id, up: W.bent(Z.turned(shape.V, m), f.S) }; F.M = { V: Z.turned(F.up, [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]), T: shape.T, C: shape.C }; } return F.M;
  }
  function made(quick) {   // quick, while a finger moves: without the steps that take long
    var c = now.ch, k = JSON.stringify([now.pose.tilt, now.pose.lean, now.pose.turn]), N = built(), M;
    if (A.of !== N || A.k !== k) { A = { of: N, k: k, M: { V: Z.turned(N.V, Z.matrix(now.pose)), T: N.T, C: N.C } }; A.box = Z.box(A.M.V); }
    base = A.box; M = A.M;
    if (!quick) {
      k = steps(c); if (B.of !== M || B.k !== k) B = { of: M, k: k, M: E.remade(M, c) }; M = B.M; if (!M) return null;
      if (D.of !== M || D.k !== c.smooth) D = { of: M, k: c.smooth, M: E.smooth(M, 2 * c.smooth) }; M = D.M;
      if (c.round) { k = turnKey(); if (C.k !== k) C = { k: k, core: O.core(M, c.round.k, c.round.from, c.round.at), box: Z.box(M.V) }; return C.core && spinned(C.core); }
    }
    return E.stretched(M, c.parts, c.whole);
  }
  function turnKey() { var c = now.ch, r = c.round; return JSON.stringify([c.fit && c.fit.id, now.pose.tilt, now.pose.lean, now.pose.turn, steps(c), c.smooth, r.k, r.from, r.at]); }
  /* Round: the stretching is done on the profile, so that the circles stay circles and the wall keeps its thickness. */
  function spinned(q) {
    var r = now.ch.round, w = now.ch.whole, lo = q.z[0], hi = q.z[q.z.length - 1], P = []; if (!r.ends) { r.ends = q.ends; r.wall = { part: q.wall ? Math.round(1000 * q.wall / q.wide) / 1000 : 0.03 }; }   // as the network saw it, until something is chosen
    now.ch.parts.forEach(function (p) { if (p.k !== r.k || p.by === 1 || p.b <= p.a) return; var a = lo + p.a * (hi - lo), b = lo + p.b * (hi - lo), d = (b - a) * (p.by - 1); P.push([a, b, p.by, d]); hi += d; });
    return O.made(q, { wall: wall(), ends: r.ends, grip: r.grip, wide: w[across(r.k)], along: function (z) { P.forEach(function (p) { if (z > p[0]) z = z < p[1] ? p[0] + (z - p[0]) * p[2] : z + p[3]; }); return z * w[r.k]; } });
  }
  function across(k) { return k === 1 ? 2 : 1; }   // the side whose size the radius goes by
  function wall() { var r = now.ch.round, k = scale(); return r.wall.mm && k ? r.wall.mm / k : r.wall.part * C.core.wide * now.ch.whole[across(r.k)]; }   // in steps of the shape as it was built
  function slow() { if (now.ch.round && C.k !== turnKey()) return true; var c = now.ch, k = JSON.stringify([now.pose.tilt, now.pose.lean, now.pose.turn]); return anew(c) && (A.of !== built() || A.k !== k || B.of !== A.M || B.k !== steps(c)); }
  function put(M, fresh) { up = M; sizes = Z.box(M.V); view(M, fresh); tell(); }
  function settled(M) { seen = { b: Z.box(M.V), v: E.volume(M), base: base, filled: filled(M) }; return M; }
  function filled(M) { var r = now.ch.round; return !r || !M.profile || M.profile.ends === r.ends ? '' : M.profile.ends === 's' ? 'The wall is so thick that it fills the inside.' : 'The wall is so thick that it closes the other end.'; }
  function live(quick) { draft = !!quick && (anew(now.ch) || !!now.ch.round); var M = made(quick); if (M) put(M); }

  /* A choice is made: worked out in full, written down for Undo and kept. */
  function done(text, then) {   // then: told whether the change stayed
    if (!shape || working) return; note(text || ''); aside(''); if (same(now, last)) { if (JSON.stringify(now) !== JSON.stringify(last)) { last = copy(now); keep(); } if (draft) live(false); fields(); if (then) then(true); return; }
    var heavy = slow();
    function go() {
      var M = null, bad = '', gone1 = false; try { M = made(false); } catch (e) { bad = 'This change did not work: ' + String(e && e.message || e).slice(0, 120); }
      var other = (now.ch.fit && now.ch.fit.id) !== (last.ch.fit && last.ch.fit.id);
      if (M && other && now.known) { now.known.r = Z.box(M.V)[now.known.which] / base[now.known.which]; if (now.ch.round && now.ch.round.wall.mm) M = made(false); }   // the length that was typed stays as it was typed
      else if (M && now.ch.round && last.ch.round && now.known && last.known && JSON.stringify(now.pose) !== JSON.stringify(last.pose)) {   // a round shape is the same however it is turned upright, so it keeps its real size
        now.known.r = last.known.r * seen.base[last.known.which] / base[last.known.which]; if (now.ch.round.wall.mm) M = made(false);
      }
      draft = false; lock(false);
      var turned = JSON.stringify(now.ch.round) !== JSON.stringify(last.ch.round), text = '';
      if (!M) { gone1 = true; now = copy(last); note(bad || (last.ch.round || !C.k || C.core ? 'Nothing would be left of the shape, so this change was taken back.' : 'No round shape was found about this line, so this change was taken back.')); M = made(false); } else {
        text = filled(M); if (text && text !== seen.filled) { /* said below */ } else if (turned && now.ch.round) text = (!last.ch.round || last.ch.round.k !== now.ch.round.k) && C.core.off > 0.14 ? 'This shape does not look round about this line, so look at it from all sides.' : '';
        else text = !turned && !other && heavy && lost(M) ? 'A part of the shape went away with this change. Undo brings it back.' : '';
        if (text) note(text); past.push(last); if (past.length > 60) past.shift(); last = copy(now);
      }
      put(settled(M)); fields(); keep(); if (then) then(!bad && !gone1);
    }
    if (heavy) { lock(true); setTimeout(go, 40); } else go();
  }
  /* Against the shape before this change: much less of it, or a side much shorter, but for the side that a mirror changes. */
  function lost(M) { var b = Z.box(M.V), m = now.ch.mirror || last.ch.mirror; return JSON.stringify(now.pose) === JSON.stringify(last.pose) && (!m && E.volume(M) < 0.75 * seen.v || SIDE.some(function (x, k) { return !(m && m.k === k) && b[x] < 0.95 * seen.b[x]; })); }
  function lock(on) { working = on; show('wait', on); ['tabs', 'p-size', 'p-part', 'p-mirror', 'p-round', 'p-clean', 'p-up', 'undo', 'first', 'sidePick'].forEach(function (k) { $(k).classList.toggle('off', on); }); }
  function note(t) { $('note').textContent = t; show('note', !!t); }
  function unsure() { show('unsure', !sure && !now.hand); }
  function goTo(state, text) { aside(''); now = full(state); last = copy(now); note(text || ''); function go() { lock(false); draft = false; put(settled(made(false))); fields(); unsure(); keep(); } if (slow()) { lock(true); setTimeout(go, 40); } else go(); }
  $('undo').addEventListener('click', function () {   // a change that was begun and not finished goes first
    if (working || !shape) return; if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); if (working) return; if (!same(now, last)) { goTo(last); return; } if (past.length) goTo(past.pop());
  });
  $('first').addEventListener('click', function () { if (working || !changed(now.ch)) return; if (now.ch.fit && now.ch.fit.pose && !now.hand) now.pose = copy(now.ch.fit.pose); now.ch = none(); done('This is the shape as it was built. Undo brings your changes back.'); });

  function record() { return { V: shape.V, T: shape.T, C: shape.C, pose: last.pose, known: last.known, hand: last.hand, ch: last.ch, past: past, photos: photos, made: up && up.profile ? Object.assign({ mm: scale() }, up.profile) : null }; }   // made: a round shape as numbers, its profile and wall in steps, and how many millimetres a step is
  function keep() { if (shape) S.put('shape', record()); }
  function hold(M, was, loose, first) {   // a new shape, or the last one again; loose: it is only looked at and not kept; first: the outline in its photo
    var l = Z.level(M); shape = M; A = {}; B = {}; D = {}; C = {}; F = {}; draft = false; note(''); aside(''); photos = was && was.photos || (first ? [first] : []);
    now = { pose: was ? was.pose : { lean: 0, tilt: l.tilt, turn: l.turn }, known: was && was.known || null, hand: !!(was && was.hand), ch: Object.assign(none(), was && was.ch) }; past = was && was.past || []; if (now.known && !now.known.r) now.known.r = 1;
    last = copy(now); show('gone', false); show('three', true); var N = made(false); if (!N) { now.ch = none(); last = copy(now); past = []; N = made(false); }
    var m = Z.matrix(now.pose); far = 0; eye = { a: Math.atan2(m[3], m[0]) + 0.25, b: Math.max(0.12, Math.min(1.2, now.pose.tilt * Math.PI / 180)), s: 0.9 }; put(settled(N), true); choose('size'); sure = l.sure > 1.3 || !!now.ch.fit; unsure(); if (!was && !loose) keep();
  }

  /* ---------- sizes ---------- */
  function scale() { var n = now.known; return n && base[n.which] ? n.value * UNIT[n.unit] / (base[n.which] * n.r) : 0; }   // millimetres for one step of the shape as it was built
  function length(v) { var k = scale(); return k ? Z.text(v * k / UNIT[now.known.unit]) + ' ' + now.known.unit : Math.round(100 * v / Math.max(sizes.width, sizes.height, sizes.depth)) + '%'; }
  function tell() {
    var k = scale(), n = now.known; SIDE.forEach(function (x) { $(x).textContent = length(sizes[x]); }); var same = k && Math.abs(sizes[n.which] * k / (n.value * UNIT[n.unit]) - 1) < 0.003;
    $('hint').textContent = !k ? 'Shown as parts of the longest side. Choose the side you know, check that it is the blue one, and type its length. Until then a saved STL has 100 mm as its longest side.' : same ? 'The blue side is the ' + n.which + ' you typed, and the other two follow from it.' : 'You typed ' + Z.text(n.value) + ' ' + n.unit + ' for the ' + n.which + '. Now it is ' + length(sizes[n.which]) + '.';
    show('undo', past.length > 0); show('first', changed(now.ch)); numbers(); marks();
  }
  function numbers() {   // what stands beside the sliders
    var c = now.ch, k = scale(), p = c.parts[c.parts.length - 1] || { k: 2, a: 0, b: 0.5, by: 1 }, side = sizes[SIDE[p.k]], w = band(p), long = Math.max(base.width, base.height, base.depth);
    for (var i = 0; i < 3; i++) { if (document.activeElement !== $('t' + i)) $('t' + i).value = k ? Z.text(sizes[SIDE[i]] * k / UNIT[now.known.unit]) : String(Math.round(100 * c.whole[i])); $('u' + i).textContent = k ? now.known.unit : '%'; }
    $('sizeHelp').textContent = (c.round ? 'The shape is round, so two of the sides change together. ' : '') + (k ? 'Move a slider or type the size you want.' + (c.round ? '' : ' Each side changes by itself.') : (c.round ? '' : 'Each side changes by itself, and ') + '100% leaves it as it is. Type a length you know above, and you can type real sizes here.');
    $('oa').textContent = length(w[0] * side); $('ob').textContent = length(w[1] * side); $('ok').textContent = length((w[1] - w[0]) * side);
    $('om').textContent = (+$('pm').value).toFixed(0) + '%'; $('os').textContent = +$('cs').value ? $('cs').value : 'off';
    if (c.round && c.round.ends && C.core) { var t = wall(); if (document.activeElement !== $('tw')) $('tw').value = k ? Z.text(t * k / UNIT[now.known.unit]) : Z.text(100 * t / (C.core.wide * c.whole[across(c.round.k)])); $('uw').textContent = k ? now.known.unit : '%'; $('filled').textContent = up && up.profile ? filled(up) : ''; show('filled', !!$('filled').textContent); $('orm').textContent = c.round.at ? (c.round.at > 0 ? '+' : '') + Math.round(1000 * c.round.at) / 10 + '%' : 'as found'; }
    [['ot', 'ct'], ['of', 'cf']].forEach(function (q) { var v = +$(q[1]).value; $(q[0]).textContent = !v ? 'off' : k ? Z.text(v / 100 * long * k / UNIT[now.known.unit]) + ' ' + now.known.unit : v + '%'; });
  }
  /* Where the last part begins and ends in the shape as it is shown, 0 to 1. */
  function band(p) { var t = 1 + (p.b - p.a) * (p.by - 1); return p.b > p.a ? [p.a / t, (p.a + (p.b - p.a) * p.by) / t] : [p.a, p.a]; }
  function through(k, x) { now.ch.parts.forEach(function (p) { if (p.k !== k || p.b <= p.a) return; var t = 1 + (p.b - p.a) * (p.by - 1); x = (x <= p.a ? x : x < p.b ? p.a + (x - p.a) * p.by : x + (p.b - p.a) * (p.by - 1)) / t; }); return x; }
  function names(id, N) { Array.prototype.forEach.call($(id).children, function (b) { if (N[b.dataset.v]) b.textContent = N[b.dataset.v]; }); }
  function pressed(id, v) { Array.prototype.forEach.call($(id).children, function (b) { b.setAttribute('aria-pressed', String(b.dataset.v === v)); }); }
  function fields() {   // the sliders as the state has them
    var c = now.ch, p = c.parts[c.parts.length - 1] || { k: 2, a: 0, b: 0.5, by: 1 }, i, n = now.known; for (i = 0; i < 3; i++) $('w' + i).value = Math.log2(c.whole[i]);
    $('pa').value = 100 * p.a; $('pb').value = 100 * p.b; $('pk').value = Math.log2(p.by); pressed('dir', String(p.k)); pressed('mir', c.mirror ? c.mirror.k + (c.mirror.sign > 0 ? '+' : '-') : ''); $('pm').value = c.mirror ? 100 * c.mirror.at : 50; $('pm').disabled = !c.mirror;
    var r = c.round; pressed('rk', r ? String(r.k) : ''); show('roundMore', !!r); if (r) {
      pressed('re', r.ends); pressed('rf', r.from); pressed('rg', r.grip ? '1' : ''); $('rm').value = 100 * r.at; show('roundMid', r.from !== 'both'); show('roundWall', r.ends !== 's'); show('roundGrip', !!(C.core && C.core.grip)); if (C.core && r.ends) $('rw').value = Math.log2(100 * wall() / (C.core.wide * c.whole[across(r.k)]));
      names('re', { t: ['Open in front', 'Open on the right', 'Open on top'][r.k], b: ['Open at the back', 'Open on the left', 'Open below'][r.k] }); names('rf', { '-': r.k === 1 ? 'From below' : 'Left side', '+': r.k === 1 ? 'From above' : 'Right side' });
    }
    pair();
    Array.prototype.forEach.call($('dir').children, function (b) { b.disabled = !!r && +b.dataset.v !== r.k; });
    $('cs').value = c.smooth; $('ct').value = 100 * c.thin; $('cf').value = 100 * c.fill; ['tilt', 'lean', 'turn'].forEach(function (k) { $(k).value = now.pose[k]; });
    if (n) { $('which').value = n.which; $('unit').value = n.unit; if (document.activeElement !== $('long')) $('long').value = n.value; } else if (document.activeElement !== $('long')) $('long').value = ''; $('plain').textContent = colours ? 'Without colours' : 'With colours'; tell();
  }
  function choose(t) { tab = t; pressed('tabs', t); ['size', 'part', 'mirror', 'round', 'clean', 'up'].forEach(function (k) { show('p-' + k, k === t); }); note(''); fields(); }

  /* ---------- the sliders ---------- */
  function tap(id, f) { $(id).addEventListener('click', function (e) { var b = e.target.closest('button'); if (b && shape && !working) f(b.dataset.v); }); }
  function slide(id, move, quick) { $(id).addEventListener('input', function () { if (!shape || working) return; move(+this.value); next = quick; soon(true); }); $(id).addEventListener('change', function () { if (!shape || working) return; move(+this.value); wants = false; done(); }); }
  tap('tabs', choose);
  function wide(i, by) { var r = now.ch.round, k = scale(); if (r && r.wall && !r.wall.mm && k && C.core) r.wall.mm = wall() * k; now.ch.whole[i] = by; if (r && i !== r.k) now.ch.whole[3 - i - r.k] = by; }   // the two sides across a round shape go together
  [0, 1, 2].forEach(function (i) {
    slide('w' + i, function (v) { wide(i, Math.abs(v) < 0.03 ? 1 : Math.pow(2, v)); });
    function typed() { var v = Z.number($('t' + i).value.replace('%', '')), k = scale(); if (!v) return; wide(i, Math.max(0.05, Math.min(20, k ? now.ch.whole[i] * v * UNIT[now.known.unit] / (sizes[SIDE[i]] * k) : v / 100))); }
    $('t' + i).addEventListener('change', function () { if (!shape || working) return; if (Math.abs(Z.number(this.value) - Z.number(this.dataset.was || '')) > 0) typed(); this.blur(); done(); fields(); });
    $('t' + i).addEventListener('focus', function () { this.dataset.was = this.value; this.select(); });
    $('t' + i).addEventListener('keydown', function (e) { if (e.key === 'Enter') this.blur(); });
  });
  slide('pa', function (v) { var p = part(); p.a = Math.min(v / 100, p.b); }); slide('pb', function (v) { var p = part(); p.b = Math.max(v / 100, p.a); }); slide('pk', function (v) { part().by = Math.abs(v) < 0.03 ? 1 : Math.pow(2, v); });
  function another(k) { var p = part(); if (p.by !== 1) now.ch.parts.push({ k: k, a: 0, b: 0.5, by: 1 }); else p.k = k; last.ch.parts = copy(now.ch.parts); keep(); fields(); }   // no step of its own: the shape is still the same
  tap('dir', function (v) { if (+v !== part().k) another(+v); }); $('more').addEventListener('click', function () { if (!shape || working) return; if (part().by === 1) { note('Change the length of this part first.'); return; } another(part().k); note('Set From and To for the next part.'); });
  tap('mir', function (v) { now.ch.mirror = v ? { k: +v[0], sign: v[1] === '+' ? 1 : -1, at: now.ch.mirror && now.ch.mirror.k === +v[0] ? now.ch.mirror.at : 0.5 } : null; done(); fields(); });
  slide('pm', function (v) { if (now.ch.mirror) now.ch.mirror.at = v / 100; }, true);
  tap('rk', function (v) {
    var r = now.ch.round, w = now.ch.whole; if (r && String(r.k) !== v) { w[3 - r.k - across(r.k)] = w[across(r.k)] * (r.was || 1); now.ch.round = null; }   // the other side gets back what it had before the shape was round
    if (v !== '' && !now.ch.round) { now.ch.round = { k: +v, from: 'both', at: 0, ends: null, wall: null, grip: true, was: w[3 - v - across(+v)] / w[across(+v)] }; wide(across(+v), w[across(+v)]); if (part().k !== +v) now.ch.parts.push({ k: +v, a: 0, b: 0.5, by: 1 }); }
    done(); fields();
  });
  tap('re', function (v) { if (now.ch.round) now.ch.round.ends = v; done(); fields(); }); tap('rf', function (v) { if (now.ch.round) now.ch.round.from = v; done(); fields(); }); tap('rg', function (v) { if (now.ch.round) now.ch.round.grip = !!v; done(); fields(); });
  slide('rm', function (v) { if (now.ch.round) now.ch.round.at = v / 100; }, true);
  function thick(t) { var k = scale(), r = now.ch.round; r.wall = { part: t / (C.core.wide * now.ch.whole[across(r.k)]) }; if (k) r.wall.mm = t * k; }
  slide('rw', function (v) { if (now.ch.round && C.core) thick(Math.pow(2, v) / 100 * C.core.wide * now.ch.whole[across(now.ch.round.k)]); });
  $('tw').addEventListener('change', function () { if (!shape || working || !now.ch.round || !C.core) return; var v = Z.number(this.value.replace('%', '')), k = scale(); if (v && this.value !== this.dataset.was) thick(k ? v * UNIT[now.known.unit] / k : v / 100 * C.core.wide * now.ch.whole[across(now.ch.round.k)]); this.blur(); done(); fields(); });
  $('tw').addEventListener('focus', function () { this.dataset.was = this.value; this.select(); }); $('tw').addEventListener('keydown', function (e) { if (e.key === 'Enter') this.blur(); });
  slide('cs', function (v) { now.ch.smooth = v; }, 'words'); slide('ct', function (v) { now.ch.thin = v / 100; }, 'words'); slide('cf', function (v) { now.ch.fill = v / 100; }, 'words');
  ['tilt', 'lean', 'turn'].forEach(function (k) { slide(k, function (v) { now.pose[k] = v; now.hand = true; unsure(); }, true); });
  $('auto').addEventListener('click', function () { if (!shape || working) return; var l = Z.level(built(), 0); now.pose = { lean: 0, tilt: l.tilt, turn: l.turn }; now.hand = false; unsure(); done(); fields(); });
  function learn() { var v = Z.number($('long').value), w = $('which').value, n = now.known; if (n && v === n.value && w === n.which) { n.unit = $('unit').value; again(); return; } now.known = v ? { which: w, value: v, unit: $('unit').value, r: sizes[w] / base[w] } : null; again(); }
  function again() { if (now.ch.round && now.ch.round.wall && now.ch.round.wall.mm) live(false); else tell(); }   // a wall in millimetres changes with the length that is known
  $('long').addEventListener('input', function () { if (shape && !working) learn(); }); ['which', 'unit'].forEach(function (k) { $(k).addEventListener('change', function () { if (shape && !working) { learn(); done(); } }); }); $('long').addEventListener('change', function () { if (shape && !working) done(); });

  /* While a number is typed the keyboard takes half the screen, so the picture gives way. */
  $('three').addEventListener('focusin', function (e) { if (e.target.type === 'text') $('stand').classList.add('typing'); }); $('three').addEventListener('focusout', function () { $('stand').classList.remove('typing'); });

  /* ---------- a second photo ----------
     photos: the outlines of all photos of this shape, the first one first. The state says which of them it was fitted to, so that Undo brings the one before back. */
  function aside(t, bad) { $('sideNote').textContent = t; $('sideNote').className = bad ? 'wrong' : ''; show('sideNote', !!t); }
  function points(L) { var o = [], i; for (i = 0; i < L.length; i += 4) o.push([L[i], L[i + 1], L[i + 2], L[i + 3]]); return o; }
  function outline(c) { var L = W.outline(c.A, c.w, c.h, W.focal(c.w, c.h, c.lens.mm), 700), o = new Float32Array(4 * L.length); L.forEach(function (p, i) { o.set(p, 4 * i); }); var n = 0, i; for (i = 0; i < c.w; i++) n += (c.A[i] > 0.5) + (c.A[(c.h - 1) * c.w + i] > 0.5); for (i = 0; i < c.h; i++) n += (c.A[i * c.w] > 0.5) + (c.A[i * c.w + c.w - 1] > 0.5);
    return { L: o, sure: !!c.lens.mm, up: c.lens.up, cut: n > 0.01 * (c.w + c.h) };   // cut: it reaches over the edge of the picture
  }
  function pair() {   // both photos as outlines, with the shape behind them as it is seen from there
    var f = now.ch.fit; show('second', !!page.cut && photos.length > 0); show('noSecond', !!page.cut && !photos.length); show('pair', !!f); show('how', !f); show('guess', !f); show('better', !!f); $('sidePick').textContent = f ? 'Take another side photo' : 'Take or choose the side photo';
    $('pairText').textContent = f ? 'Left the first photo, right the one from the side. Blue is the outline in the photo, grey the shape. Where they lie apart, or if the blue line missed a part of the thing, take the side photo again.' : ''; if (!f || !W || pair.of === f.id) return; pair.of = f.id; built();
    f.use.forEach(function (n, i) {
      var L = points(photos[n].L), N = 240, R = W.rim(F.up, shape.T, f.C[i], W.frame(L), N), c = $('pic' + i), g = c.getContext('2d'), im = g.createImageData(N, N), x, y; for (y = 0; y < N; y++) for (x = 0; x < N; x++) if (R.own[(N - 1 - y) * N + x]) { var o = 4 * (y * N + x); im.data[o] = im.data[o + 1] = im.data[o + 2] = 150; im.data[o + 3] = 150; }
      g.putImageData(im, 0, 0); g.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--accent'); L.forEach(function (p) { g.beginPath(); g.arc(R.x0 + R.s * p[0], N - R.y0 - R.s * p[1], 1.4, 0, 7); g.fill(); });
    });
  }
  function search(d) {   // beside the page where that works, and otherwise in it
    return new Promise(function (ok, no) {
      function here() { setTimeout(function () { try { ok(W.fit(d.M, d.ms, d.views)); } catch (e) { no(e); } }, 40); }
      var w = null, late; try { w = new Worker(page.views); } catch (e) { here(); return; } late = setTimeout(function () { w.terminate(); no(new Error('The search took too long and was stopped. Please try again.')); }, 120000); w.onmessage = function (e) { clearTimeout(late); w.terminate(); if (e.data.bad) no(new Error(e.data.bad)); else ok(e.data); }; w.onerror = function (e) { if (e.preventDefault) e.preventDefault(); clearTimeout(late); w.terminate(); here(); }; w.postMessage(d);
    });
  }
  function ways() {   // the ways the shape may stand, for the search to choose from: as it was found to stand, and as seen from other heights; set upright by hand it stands as it does
    if (now.hand) return [Z.matrix(now.pose)]; if (photos[0].up > -5 && photos[0].up < 80) return [Z.matrix({ lean: 0, tilt: photos[0].up, turn: Z.front(shape, 0, photos[0].up) })];
    var l = Z.level(shape), L = l.tilt > -5 && l.tilt < 60 ? [l] : []; [0, 10, 20, 30, 42].forEach(function (t) { if (!L.length || L[0] !== l || Math.abs(t - l.tilt) > 5) L.push({ lean: 0, tilt: t, turn: Z.front(shape, 0, t) }); }); return L.map(Z.matrix);
  }
  async function second(f, picture) {
    if (!shape || working || page.busy()) return null; if (photos[0].cut) { aside('In the first photo a part of the thing was outside the picture, so a photo from the side cannot be fitted to it. Please build the shape from a photo that shows all of it.', true); return null; } var of = shape; note(''); aside('Cutting the object out'); lock(true);
    try {
      var c = await page.cut(f, picture, aside), p = outline(c); if (p.L.length < 4 * 40) throw new Error('No object was found in this photo.'); if (p.cut) throw new Error('A part of the thing is outside this picture. Please take it again with all of the thing in it.'); aside('Fitting the shape to both photos'); if (shape !== of) return null;
      await new Promise(function (ok) { setTimeout(ok, 30); }); var t = performance.now(), r = await search({ M: { V: shape.V, T: shape.T }, ms: ways(), views: [{ L: points(photos[0].L), sure: photos[0].sure, up: photos[0].up }, { L: points(p.L), sure: p.sure, up: p.up, turns: [90, -90, 45, -45, 65, -65, 115, -115] }] }); if (shape !== of) return null;
      if (page.say) page.say('Side photo: rims off by ' + (100 * r.was).toFixed(2) + '%, bent ' + (100 * r.off).toFixed(2) + '%, seen from ' + r.C.map(function (c) { var a = W.angles(c); return a.turn.toFixed(0) + '/' + a.up.toFixed(0); }).join(' and ') + ', in ' + P3D.sec(performance.now() - t));
      var a0 = W.angles(r.C[0]).turn, gap = Math.abs((W.angles(r.C[1]).turn - a0 + 540) % 360 - 180);
      if (!(r.off < 0.02) || gap < 25 || gap > 150) { aside('This photo does not fit the shape as one from its side. Please check that it is the same thing, standing as it did, and take the photo again from straight at its side.', true); return null; }
      function short(v) { return Math.round(1e5 * v) / 1e5; } photos.push(p); now.ch.fit = { id: Date.now().toString(36), pose: now.ch.fit ? now.ch.fit.pose : copy(now.pose), m: Array.from(r.m), use: [0, photos.length - 1], off: short(r.off), S: { skew: r.S.skew, by: r.S.by, mid: r.S.mid, lo: r.S.lo, size: r.S.size, U: r.S.U ? Array.from(r.S.U, short) : null }, C: r.C.map(function (c) { return { r: c.r, u: c.u, b: c.b, at: c.at, f: c.f }; }) };
      var had = now.ch.parts.some(function (p) { return p.by !== 1; }) || now.ch.whole.some(function (v) { return v !== 1; }); now.ch.whole = [1, 1, 1]; now.ch.parts = []; if (!now.hand) { now.pose = Z.snug(built().V, Z.level(built(), 0, Math.asin(Math.max(-1, Math.min(1, r.m[6]))) * 180 / Math.PI)); sure = true; unsure(); } lock(false); if (!await new Promise(function (ok) { done('', ok); })) return null; aside((r.off < 0.011 ? 'The shape now fits both photos.' : 'The shape fits the two photos only roughly. Please look at the two pictures above.') + (had ? ' The sizes you had set by hand are taken back.' : '') + ' Undo brings the one before back.'); return r;
    } catch (e) { aside(String(e && e.message || e).slice(0, 200), true); if (page.say) page.say('  side photo: ' + String(e && e.message || e).slice(0, 300)); return null; } finally { if (working) lock(false); }
  }
  $('side').addEventListener('change', function () { var f = this.files[0]; this.value = ''; if (f) second(f); });

  /* ---------- the picture, turned with a finger ---------- */
  var eye = { a: 0.5, b: 0.35, s: 0.9 }, far = 0, mid = [0, 0, 0], held = new Map(), due = false, wants = false, next = false, gl = null, prog = null, buf = null, at = {}, had = null, tris = 0;
  function soon(again) { if (again) wants = true; if (due) return; due = true; requestAnimationFrame(function () { due = false; if (!shape) return; if (wants) { wants = false; if (next === 'words') numbers(); else live(next); } else { draw(); marks(); } }); }
  function normals(M) {
    var V = M.V, T = M.T, N = new Float32Array(V.length), i; for (i = 0; i < T.length; i += 3) {
      var a = 3 * T[i], b = 3 * T[i + 1], c = 3 * T[i + 2], ux = V[b] - V[a], uy = V[b + 1] - V[a + 1], uz = V[b + 2] - V[a + 2], wx = V[c] - V[a], wy = V[c + 1] - V[a + 1], wz = V[c + 2] - V[a + 2], x = uy * wz - uz * wy, y = uz * wx - ux * wz, z = ux * wy - uy * wx;
      N[a] += x; N[a + 1] += y; N[a + 2] += z; N[b] += x; N[b + 1] += y; N[b + 2] += z; N[c] += x; N[c + 1] += y; N[c + 2] += z;
    } return N;
  }
  function view(M, fresh) {
    var need = Math.hypot(sizes.width, sizes.height, sizes.depth) / 2 || 1; far = fresh || !far ? need : Math.max(need, Math.min(far, 1.5 * need)); mid = [0, 1, 2].map(function (q) { return (sizes.lo[q] + sizes.hi[q]) / 2; });
    if (gl && gl.isContextLost()) { prog = null; return; }
    if (!prog) {
      gl = gl || $('view').getContext('webgl', { antialias: true }); if (!gl) { draw(); return; } if (gl.isContextLost()) return; gl.getExtension('OES_element_index_uint');
      var sh = function (kind, src) { var s = gl.createShader(kind); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s); }; prog = gl.createProgram();
      sh(gl.VERTEX_SHADER, 'attribute vec3 p,n,c;uniform vec3 r,u,e,m;uniform vec2 s;uniform float k;varying vec3 vn,vc;void main(){vec3 q=p-m;gl_Position=vec4(dot(q,r)*s.x,dot(q,u)*s.y,-dot(q,e)*s.y*.2,1.);vn=vec3(dot(n,r),dot(n,u),dot(n,e));vc=mix(vec3(.62,.68,.78),c,k);}');
      sh(gl.FRAGMENT_SHADER, 'precision mediump float;varying vec3 vn,vc;void main(){vec3 n=normalize(vn);float l=.35+.75*max(0.,dot(n,normalize(vec3(-.35,.5,.8))));gl_FragColor=vec4(vc*l,1.);}');
      gl.linkProgram(prog); gl.useProgram(prog); buf = { p: gl.createBuffer(), n: gl.createBuffer(), c: gl.createBuffer(), t: gl.createBuffer() }; ['r', 'u', 'e', 'm', 's', 'k'].forEach(function (x) { at[x] = gl.getUniformLocation(prog, x); });
      ['p', 'n', 'c'].forEach(function (x) { var o = gl.getAttribLocation(prog, x); gl.bindBuffer(gl.ARRAY_BUFFER, buf[x]); gl.enableVertexAttribArray(o); gl.vertexAttribPointer(o, 3, gl.FLOAT, false, 0, 0); }); gl.enable(gl.DEPTH_TEST); had = null;
    }
    function fill(x, v) { gl.bindBuffer(gl.ARRAY_BUFFER, buf[x]); gl.bufferData(gl.ARRAY_BUFFER, v, gl.DYNAMIC_DRAW); }
    fill('p', M.V); fill('n', normals(M)); if (had !== M.C) { had = M.C; fill('c', M.C); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buf.t); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, M.T, gl.STATIC_DRAW); } tris = M.T.length; draw();
  }
  $('view').addEventListener('webglcontextlost', function (e) { e.preventDefault(); prog = null; }); $('view').addEventListener('webglcontextrestored', function () { prog = null; if (up) view(up); });
  function draw() {
    if (!up) return; var c = $('view'), d = Math.min(2, devicePixelRatio || 1), w = Math.round(c.clientWidth * d), h = Math.round(c.clientHeight * d); if (!w || !h) return; if (!gl) { byHand(c, w, h); return; } if (!prog || gl.isContextLost()) return;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } var a = Math.cos(eye.a), b = Math.sin(eye.a), g = Math.cos(eye.b), e = Math.sin(eye.b), z = 0.92 * eye.s / far * Math.min(1, w / h);
    gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.uniform3f(at.r, -b, a, 0); gl.uniform3f(at.u, -e * a, -e * b, g); gl.uniform3f(at.e, g * a, g * b, e); gl.uniform3f(at.m, mid[0], mid[1], mid[2]); gl.uniform2f(at.s, z * h / w, z); gl.uniform1f(at.k, colours ? 1 : 0);
    gl.drawElements(gl.TRIANGLES, tris, gl.UNSIGNED_INT, 0);
  }
  function byHand(c, w, h) {   // where the browser has no WebGL: the triangles that face the eye, the farthest first
    c.width = w; c.height = h; var g = c.getContext('2d'), M = up; if (!g) return;
    var A = Math.cos(eye.a), B = Math.sin(eye.a), D = Math.cos(eye.b), F = Math.sin(eye.b), z = 0.46 * Math.min(w, h) * eye.s / far, n = M.V.length / 3, Q = new Float32Array(3 * n), L = [], i, k;
    for (i = 0; i < n; i++) { var x = M.V[3 * i] - mid[0], y = M.V[3 * i + 1] - mid[1], t = M.V[3 * i + 2] - mid[2]; Q[3 * i] = w / 2 + z * (-B * x + A * y); Q[3 * i + 1] = h / 2 - z * (-F * A * x - F * B * y + D * t); Q[3 * i + 2] = z * (D * A * x + D * B * y + F * t); }
    for (i = 0; i < M.T.length; i += 3) {
      var a = 3 * M.T[i], b = 3 * M.T[i + 1], e = 3 * M.T[i + 2], p = [Q[b] - Q[a], Q[a + 1] - Q[b + 1], Q[b + 2] - Q[a + 2]], q = [Q[e] - Q[a], Q[a + 1] - Q[e + 1], Q[e + 2] - Q[a + 2]];
      var N = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]]; if (N[2] <= 0) continue;
      var l = 0.35 + 0.75 * Math.max(0, (-0.348 * N[0] + 0.497 * N[1] + 0.795 * N[2]) / Math.hypot(N[0], N[1], N[2])), C = []; for (k = 0; k < 3; k++) C.push(Math.min(255, Math.round(255 * l * (colours ? (M.C[a + k] + M.C[b + k] + M.C[e + k]) / 3 : [0.62, 0.68, 0.78][k]))));
      L.push([Q[a + 2] + Q[b + 2] + Q[e + 2], a, b, e, 'rgb(' + C.join() + ')']);
    }
    L.sort(function (a, b) { return a[0] - b[0]; }); g.lineWidth = 0.7;
    L.forEach(function (t) { g.beginPath(); g.moveTo(Q[t[1]], Q[t[1] + 1]); g.lineTo(Q[t[2]], Q[t[2] + 1]); g.lineTo(Q[t[3]], Q[t[3] + 1]); g.closePath(); g.fillStyle = g.strokeStyle = t[4]; g.fill(); g.stroke(); });
  }
  $('view').addEventListener('pointerdown', function (e) { held.set(e.pointerId, [e.clientX, e.clientY]); try { this.setPointerCapture(e.pointerId); } catch (x) { /* not needed */ } });
  $('view').addEventListener('pointermove', function (e) {
    var p = held.get(e.pointerId); if (!p) return; var q = [e.clientX, e.clientY];
    if (held.size === 1) { eye.a -= (q[0] - p[0]) * 0.01; eye.b = Math.max(-1.57, Math.min(1.57, eye.b + (q[1] - p[1]) * 0.01)); }
    else { var o = null; held.forEach(function (v, k) { if (k !== e.pointerId) o = v; }); var a = Math.hypot(p[0] - o[0], p[1] - o[1]), b = Math.hypot(q[0] - o[0], q[1] - o[1]); if (a > 5) eye.s = Math.max(0.5, Math.min(6, eye.s * b / a)); }
    held.set(e.pointerId, q); soon();
  });
  ['pointerup', 'pointercancel'].forEach(function (k) { $('view').addEventListener(k, function (e) { held.delete(e.pointerId); }); });
  $('view').addEventListener('wheel', function (e) { e.preventDefault(); eye.s = Math.max(0.5, Math.min(6, eye.s * Math.exp(-e.deltaY * 0.001))); soon(); }, { passive: false });
  addEventListener('resize', function () { soon(); });

  function marks() {   // the box round the shape with the three sizes on it, and in blue the part or the side that a slider is about
    var v = $('view'), c = $('marks'), d = Math.min(2, devicePixelRatio || 1), w = c.width = Math.round(v.clientWidth * d), h = c.height = Math.round(v.clientHeight * d), g = c.getContext('2d'); if (!g || !sizes || !w) return;
    var a = Math.cos(eye.a), b = Math.sin(eye.a), q = Math.cos(eye.b), f = Math.sin(eye.b), lo = sizes.lo, hi = sizes.hi, z = 0.46 * Math.min(w, h) * eye.s / far, css = getComputedStyle(document.documentElement), i, k;
    function on(p) { var x = p[0] - mid[0], y = p[1] - mid[1], t = p[2] - mid[2]; return [w / 2 + z * (-b * x + a * y), h / 2 - z * (-f * a * x - f * b * y + q * t)]; }
    function corners(l, u) { var P = []; for (var i = 0; i < 8; i++) P.push(on([0, 1, 2].map(function (k) { return i >> k & 1 ? u[k] : l[k]; }))); return P; }
    function edges(P) { for (var i = 0; i < 8; i++) for (var k = 0; k < 3; k++) if (!(i >> k & 1)) { g.beginPath(); g.moveTo(P[i][0], P[i][1]); g.lineTo(P[i | 1 << k][0], P[i | 1 << k][1]); g.stroke(); } }
    var P = corners(lo, hi), blue = css.getPropertyValue('--accent'); g.lineWidth = d; g.strokeStyle = css.getPropertyValue('--line'); edges(P);
    var s = null, m = now.ch.mirror; if (tab === 'part') { var p = now.ch.parts[now.ch.parts.length - 1] || { k: 2, a: 0, b: 0.5, by: 1 }; s = [p.k].concat(band(p)); } else if (tab === 'mirror' && m && draft) { var t0 = through(m.k, m.at); s = m.sign > 0 ? [m.k, t0, 1] : [m.k, 0, t0]; }
    if (tab === 'round' && now.ch.round && C.core) {   // the middle line; while it is moved, in the shape as it was before
      var R0 = now.ch.round, z0 = C.core.z[0], z1 = C.core.z[C.core.z.length - 1], more = 0.08 * (z1 - z0), ends = [z0 - more, z1 + more].map(function (z) {
        if (!draft) return [0, 1, 2].map(function (k) { return k === R0.k ? (z < z0 ? lo[k] - 0.08 * (hi[k] - lo[k]) : hi[k] + 0.08 * (hi[k] - lo[k])) : 0; });
        var p = C.core.place(R0.at * C.core.span, z); return p.map(function (v, k) { var x = (v - C.box.lo[k]) / (C.box.hi[k] - C.box.lo[k]); return lo[k] + (x < 0 || x > 1 ? x : through(k, x)) * (hi[k] - lo[k]); });
      }), e0 = on(ends[0]), e1 = on(ends[1]); g.strokeStyle = blue; g.lineWidth = 2 * d; g.setLineDash([10 * d, 4 * d, 2 * d, 4 * d]); g.beginPath(); g.moveTo(e0[0], e0[1]); g.lineTo(e1[0], e1[1]); g.stroke(); g.setLineDash([]);
    }
    if (s) {
      var l = lo.slice(), u = hi.slice(); l[s[0]] = lo[s[0]] + s[1] * (hi[s[0]] - lo[s[0]]); u[s[0]] = lo[s[0]] + s[2] * (hi[s[0]] - lo[s[0]]); var R = corners(l, u); g.fillStyle = g.strokeStyle = blue; g.lineWidth = 1.5 * d;
      for (k = 0; k < 3; k++) for (i = 0; i < 2; i++) { var o = i << k, x = 1 << (k + 1) % 3, y = 1 << (k + 2) % 3; g.globalAlpha = 0.1; g.beginPath(); [o, o | x, o | x | y, o | y].forEach(function (j, n) { if (n) g.lineTo(R[j][0], R[j][1]); else g.moveTo(R[j][0], R[j][1]); }); g.closePath(); g.fill(); }
      g.globalAlpha = 1; edges(R);
    }
    g.font = '600 ' + 13 * d + 'px -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    SIDE.forEach(function (x, k) {   // on the side nearest to the edge of the picture: the lowest for width and depth, the leftmost for height
      var best = null; for (var i = 0; i < 8; i++) if (!(i >> k & 1)) { var a = P[i], b = P[i | 1 << k], v = k < 2 ? a[1] + b[1] : -a[0] - b[0]; if (!best || v > best[2]) best = [a, b, v]; }
      if (Math.hypot(best[0][0] - best[1][0], best[0][1] - best[1][1]) < 14 * d) return;
      var mine = !s && x === $('which').value; g.strokeStyle = mine ? blue : css.getPropertyValue('--muted'); g.lineWidth = (mine ? 3 : 1.5) * d; g.beginPath(); g.moveTo(best[0][0], best[0][1]); g.lineTo(best[1][0], best[1][1]); g.stroke();
      var t = x + ' ' + length(sizes[x]), tw = g.measureText(t).width / 2 + 5 * d, mx = Math.max(tw, Math.min(w - tw, (best[0][0] + best[1][0]) / 2)), my = Math.max(11 * d, Math.min(h - 11 * d, (best[0][1] + best[1][1]) / 2));
      g.fillStyle = css.getPropertyValue('--panel'); g.fillRect(mx - tw, my - 10 * d, 2 * tw, 20 * d); g.fillStyle = mine ? blue : css.getPropertyValue('--text'); g.fillText(t, mx, my);
    });
  }

  /* ---------- the buttons ---------- */
  $('plain').addEventListener('click', function () { colours = !colours; this.textContent = colours ? 'Without colours' : 'With colours'; draw(); });
  $('save').addEventListener('click', function () {
    if (!shape || working || !up) return; var f = scale() || 100 / Math.max(sizes.width, sizes.height, sizes.depth), a = document.createElement('a'), u = URL.createObjectURL(new Blob([P3D.stl({ V: up.V.map(function (v) { return v * f; }), T: up.T })], { type: 'model/stl' }));
    a.href = u; a.download = 'photo-shape.stl'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 60000);
  });
  /* The last shape goes away when it is no longer wanted; one tap brings it back as long as the page is open. The downloaded network stays. */
  $('away').addEventListener('click', function () { if (!shape || working || page.busy()) return; gone = record(); shape = up = null; S.put('shape', null); if (page.away) page.away(); show('three', false); show('gone', true); });
  $('back').addEventListener('click', function () { if (!gone || page.busy()) return; var g = gone; gone = null; hold({ V: g.V, T: g.T, C: g.C }, g); keep(); });

  return {
    hold: hold, outline: outline, second: second, sizes: function () { return sizes; }, has: function () { return !!shape; },
    mesh: function () { return up && shape && !working ? { V: up.V, T: up.T, mm: scale() || 0 } : null; },   // the shape as it is now, and how many millimetres one step of it is, 0 while no length is known
    hide: function () { shape = up = null; show('three', false); },
    again: function (may) { return S.get('shape').then(function (o) { if (!o || shape || !may() || !o.V || !o.T || !o.C || !o.pose || !o.V.length || !o.T.length) return; try { hold({ V: o.V, T: o.T, C: o.C }, o); } catch (e) { shape = up = null; show('three', false); if (page.say) page.say('  the kept shape could not be shown: ' + String(e && e.message || e).slice(0, 200)); } }); }
  };
};
