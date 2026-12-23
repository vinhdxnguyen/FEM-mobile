// The photo start on the built page: pick the object, check the outline, one known length, then the outline joins the 2D sketch.
const fs = require('fs');
const path = require('path');
const { loadImage, createCanvas } = require('@napi-rs/canvas');
const { open } = require('./harness');
const PICS = path.join(__dirname, '..', 'photo', 'pictures');
const truth = JSON.parse(fs.readFileSync(path.join(PICS, 'truth.json'), 'utf8'));
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) { pass++; } else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
function near(a, b, tol) { return Math.abs(a - b) <= tol; }
let RECT = { left: 0, top: 40, right: 390, bottom: 440, width: 390, height: 400, x: 0, y: 40 };
async function picture(name) {
  const im = await loadImage(path.join(PICS, name + '.jpg')), c = createCanvas(im.width, im.height), g = c.getContext('2d');
  g.drawImage(im, 0, 0);
  const d = g.getImageData(0, 0, im.width, im.height);
  return { img: { data: d.data, width: im.width, height: im.height }, pic: c, image: im };
}
function start(opts) {
  const t = open(Object.assign({ each: true }, opts));
  const was = t.win.Element.prototype.getBoundingClientRect;
  t.win.Element.prototype.getBoundingClientRect = function () { return this.id === 'phCv' || this.id === 'phStage' ? RECT : was.call(this); };
  const cv = t.doc.getElementById('phCv');
  t.ph = () => t.api().x.photo;
  t.st = () => t.ph().state();
  t.pev = (type, x, y) => {
    const e = new t.win.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x + RECT.left, clientY: y + RECT.top, button: 0 });
    Object.defineProperty(e, 'pointerId', { value: 1 }); Object.defineProperty(e, 'pointerType', { value: 'touch' }); Object.defineProperty(e, 'isPrimary', { value: true });
    cv.dispatchEvent(e);
  };
  t.scr = (p) => { const v = t.ph().view; return [v.ox + p[0] * v.k, v.oy + p[1] * v.k]; };
  t.ptap = (p) => { const s = t.scr(p); t.pev('pointerdown', s[0], s[1]); t.pev('pointerup', s[0], s[1]); };
  t.pdrag = (a, b) => { const A = t.scr(a), B = t.scr(b); t.pev('pointerdown', A[0], A[1]); for (let i = 1; i <= 8; i++) t.pev('pointermove', A[0] + (B[0] - A[0]) * i / 8, A[1] + (B[1] - A[1]) * i / 8); t.pev('pointerup', B[0], B[1]); };
  t.shown = (id) => !t.hidden(id);
  return t;
}
function mid(st, P, k) {
  const o = st.o, a = o.pts[k], b = o.pts[(k + 1) % o.pts.length], sw = o.sweep[k];
  if (!sw) return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const arc = P.arcOf(a, b, sw); return [arc.c[0] + arc.r * Math.cos(arc.a0 + sw / 2), arc.c[1] + arc.r * Math.sin(arc.a0 + sw / 2)];
}
function box(pts) { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; pts.forEach((p) => { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }); return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 }; }
function allPts(prims) { return [].concat.apply([], prims.map((p) => p.pts)); }
// how far a point is from a closed run of points
function off(p, S) {
  let best = Infinity;
  for (let i = 0; i < S.length; i++) {
    const a = S[i], b = S[(i + 1) % S.length], dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
    const u = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
    best = Math.min(best, Math.hypot(p[0] - a[0] - u * dx, p[1] - a[1] - u * dy));
  }
  return best;
}
(async () => {
  // ---------- A. the way in ----------
  let t = start();
  await t.wait(120);
  ok(t.errors.length === 0, 'no load errors', t.errors);
  const P = t.win.FEMPhoto;
  ok(P && P.VERSION === 1, 'the outline part is on the page');
  const lab = t.doc.getElementById('bPhoto'), inp = t.doc.getElementById('phFile');
  ok(lab && lab.tagName === 'LABEL' && lab.getAttribute('for') === 'phFile' && lab.textContent === 'Add photo', 'Add photo opens the phone picker');
  ok(lab.parentNode.id === 'phHome' && t.doc.querySelector('#places').contains(t.doc.getElementById('plP')) && !t.doc.querySelector('#oDraw label, #oDraw input'), 'Add photo sits in Photo, beside the 2D sketch and 3D');
  ok(inp.type === 'file' && inp.getAttribute('accept') === 'image/*' && !inp.hasAttribute('capture'), 'the picker offers both camera and library');
  ok(t.hidden('photo'), 'the photo screen starts closed');

  // ---------- B. one object: no question, check, one length, 2D ----------
  let pic = await picture('bracket');
  t.ph().open(pic.img, pic.pic);
  ok(t.shown('photo') && t.st().step === 'correct', 'one object goes straight to the check', t.st().step);
  ok(t.text('phTitle') === 'Check the outline', 'title of the check');
  ok(t.shown('phBack') && t.shown('phOther') && t.shown('phNext') && t.shown('phTools'), 'buttons of the check with one object');
  // Back leads to the choice even with one object, where a tap elsewhere looks for another one
  t.click('#phBack');
  ok(t.st().step === 'pick' && /^Tap the object to use, or another spot/.test(t.text('phHint')), 'with one object, Back still opens the choice', t.text('phHint'));
  t.ptap([235, 150]);
  ok(t.st().step === 'correct', 'a tap on it takes it again', t.st().step);
  // the picture is measured again when the panel under it changes height
  const k0 = t.ph().view.k;
  RECT = Object.assign({}, RECT, { height: 200, bottom: 240 });
  t.click('#phSimpler'); t.click('#phUndo');
  ok(t.ph().view.k < k0 && near(t.ph().view.k, (200 - 28) / 480, 1e-9), 'a taller panel makes the picture smaller, and taps still land', [k0, t.ph().view.k]);
  RECT = Object.assign({}, RECT, { height: 400, bottom: 440 });
  t.click('#phSimpler'); t.click('#phUndo');
  ok(near(t.ph().view.k, k0, 1e-12), 'and back');
  ok(/^6 sides, 0 arcs\./.test(t.text('phNote')), 'the note counts sides and arcs', t.text('phNote'));
  ok(t.doc.getElementById('phUndo').disabled && t.doc.getElementById('phDrop').disabled, 'nothing to undo or remove yet');
  t.png(path.join(__dirname, 'out/photo-correct.png'), 'phCv');
  let o0 = JSON.stringify(t.st().o);
  // move a corner, then undo
  let c0 = t.st().o.pts[0].slice();
  t.pdrag(c0, [c0[0] + 30, c0[1] - 20]);
  ok(near(t.st().o.pts[0][0], c0[0] + 30, 1.5) && near(t.st().o.pts[0][1], c0[1] - 20, 1.5), 'a corner follows the finger', t.st().o.pts[0]);
  ok(!t.doc.getElementById('phUndo').disabled, 'undo is offered after a change');
  t.click('#phUndo');
  ok(JSON.stringify(t.st().o) === o0, 'undo puts the corner back');
  // bend a side into an arc and straighten it again
  let m = mid(t.st(), P, 0), a = t.st().o.pts[0], b = t.st().o.pts[1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L;
  let target = [m[0] + nx * 30, m[1] + ny * 30];
  t.pdrag(m, target);
  ok(t.st().o.sweep[0] !== 0, 'dragging the dot of a side bends it');
  let m2 = mid(t.st(), P, 0);
  ok(Math.hypot(m2[0] - target[0], m2[1] - target[1]) < 2.5, 'the arc passes under the finger', [m2, target]);
  ok(/^6 sides, 1 arc\./.test(t.text('phNote')), 'the note counts the arc', t.text('phNote'));
  t.pdrag(m2, m);
  ok(t.st().o.sweep[0] === 0, 'dragging it back makes the side straight');
  // bend the other way
  target = [m[0] - nx * 25, m[1] - ny * 25];
  t.pdrag(m, target); m2 = mid(t.st(), P, 0);
  ok(t.st().o.sweep[0] !== 0 && Math.hypot(m2[0] - target[0], m2[1] - target[1]) < 2.5, 'a side bends to either hand', [m2, target]);
  t.click('#phUndo'); t.click('#phUndo'); t.click('#phUndo');
  ok(JSON.stringify(t.st().o) === o0, 'undo steps back through the bends');
  // add a corner, then remove it
  t.ptap(mid(t.st(), P, 2));
  ok(t.st().o.pts.length === 7 && t.st().sel === 3, 'a tap on the dot of a side adds a corner there', [t.st().o.pts.length, t.st().sel]);
  ok(!t.doc.getElementById('phDrop').disabled, 'the new corner can be removed');
  t.click('#phDrop');
  ok(t.st().o.pts.length === 6 && t.st().sel === -1, 'Remove point takes it out');
  t.ptap(t.st().o.pts[4]);
  ok(t.st().sel === 4, 'a tap on a corner selects it');
  t.ptap(t.st().o.pts[4]);
  ok(t.st().sel === -1, 'a second tap lets it go');
  t.click('#phUndo'); t.click('#phUndo');
  ok(JSON.stringify(t.st().o) === o0, 'back to the outline that was found');
  // coarser and finer
  let tol0 = t.st().tol;
  t.click('#phSimpler');
  ok(t.st().tol > tol0 && t.st().o.pts.length <= 6, 'Simpler fits with fewer sides', [t.st().tol, t.st().o.pts.length]);
  t.click('#phUndo');
  ok(t.st().tol === tol0 && JSON.stringify(t.st().o) === o0, 'undo brings the finer outline back');
  t.click('#phMore');
  ok(t.st().tol < tol0 && t.st().o.pts.length >= 6, 'More detail fits with more sides', [t.st().tol, t.st().o.pts.length]);
  t.click('#phUndo');
  // the known length
  t.click('#phNext');
  ok(t.st().step === 'size' && t.shown('phSize') && t.hidden('phTools') && t.shown('phBack') && t.hidden('phOther'), 'Next asks for one length');
  let A = t.st().A, B = t.st().B, longest = 0;
  t.st().o.pts.forEach((p, k, arr) => { const q = arr[(k + 1) % arr.length]; longest = Math.max(longest, Math.hypot(q[0] - p[0], q[1] - p[1])); });
  ok(near(Math.hypot(B[0] - A[0], B[1] - A[1]), longest, 1e-6), 'the markers start on the longest side');
  t.click('#phNext');
  ok(t.st().step === 'size' && /Type the length/.test(t.text('phNote')), 'no length, no next step', t.text('phNote'));
  t.setInput('phLen', '-3'); t.click('#phNext');
  ok(t.st().step === 'size', 'a length below zero is refused');
  // a marker moves and snaps onto a corner
  let far = t.st().o.pts[3];
  t.pdrag(t.st().B, [far[0] + 4, far[1] - 3]);
  ok(t.st().B[0] === far[0] && t.st().B[1] === far[1], 'a marker snaps onto a corner', t.st().B);
  t.pdrag(t.st().B, B);
  ok(near(t.st().B[0], B[0], 1e-9) && near(t.st().B[1], B[1], 1e-9), 'and back onto the first one');
  // a length typed for one pair of points does not stay when the outline under unplaced markers changes
  t.setInput('phLen', '55'); t.click('#phBack');
  const far0 = t.st().o.pts[0].slice();
  t.pdrag(far0, [far0[0] - 60, far0[1] - 60]); t.click('#phNext');
  ok(t.doc.getElementById('phLen').value === '' || (near(t.st().A[0], A[0], 1e-9) && near(t.st().B[0], B[0], 1e-9)), 'a changed outline under the markers empties the typed length', t.doc.getElementById('phLen').value);
  t.click('#phBack'); t.click('#phUndo'); t.click('#phNext');
  ok(near(t.st().A[0], A[0], 1e-9) && near(t.st().B[1], B[1], 1e-9), 'the markers follow the outline until they are placed by hand');
  t.setInput('phLen', '300'); t.doc.getElementById('phUnit').value = 'mm'; t.doc.getElementById('phUnit').dispatchEvent(new t.win.Event('input', { bubbles: true }));
  t.png(path.join(__dirname, 'out/photo-size.png'), 'phCv');
  t.click('#phNext');
  ok(t.st().step === 'build' && t.shown('phBuild') && t.hidden('phNext'), 'with a length, the choice of 2D or 3D comes');
  const k = 0.3 / longest, bb = box(P.sample(t.st().o, 64));
  ok(t.text('phHint') === 'The outline is ' + (bb.w * k).toFixed(3) + ' m wide and ' + (bb.h * k).toFixed(3) + ' m high, leaning as it does in the photo.', 'the size is told in metres', t.text('phHint'));
  ok(/a frame of 6 members/.test(t.text('phNote')) && /not a filled plate/.test(t.text('phNote')), 'it says what the 2D sketch makes of it', t.text('phNote'));
  t.png(path.join(__dirname, 'out/photo-build.png'), 'phCv');
  t.click('#ph3d');
  ok(t.st().step === 'model' && t.shown('phModel') && t.text('phTitle') === 'Your 3D model', '3D model opens the model of the outline (test-ui-model.js has the rest)', t.st().step);
  t.click('#phBack'); ok(t.st().step === 'build' && t.hidden('phModel') && t.shown('phBuild'), 'Back leads to the choice again', t.st().step);
  t.click('#phBack');
  ok(t.st().step === 'size', 'Back goes to the length');
  t.click('#phNext');
  const want = P.toMetres(t.st().o, k);
  t.click('#ph2d');
  ok(t.hidden('photo') && t.st() === null, 'the photo screen closes');
  let S = t.S();
  ok(S.prims.length === 6 && S.prims.every((p) => p.kind === 'line' && p.id > 0), 'six straight members in the sketch', S.prims.map((p) => p.kind));
  ok(S.prims.every((p, i) => { const q = S.prims[(i + 1) % 6].pts[0], e = p.pts[1]; return near(e[0], q[0], 1e-12) && near(e[1], q[1], 1e-12); }), 'the members close the outline');
  let sb = box(allPts(S.prims));
  ok(near(sb.w, bb.w * k, 1e-9) && near(sb.h, bb.h * k, 1e-9) && near(sb.x0, 0, 1e-9) && near(sb.y0, 0, 1e-9), 'true size, standing at the origin', sb);
  ok(S.prims.every((p, i) => near(p.pts[0][0], want.pts[i][0], 1e-12) && near(p.pts[0][1], want.pts[i][1], 1e-12)), 'the corners are those of the outline');
  // the L of the bracket stands upright: the photo's top is the sketch's top
  const tp = truth.bracket.objects[0], hi = tp.reduce((a, p) => p[1] < a[1] ? p : a), tb = box(tp), sp = allPts(S.prims), shi = sp.reduce((a, p) => p[1] > a[1] ? p : a);
  ok(near((hi[0] - tb.x0) / tb.w, (shi[0] - sb.x0) / sb.w, 0.02), 'up in the photo is up in the sketch, left stays left', [(hi[0] - tb.x0) / tb.w, (shi[0] - sb.x0) / sb.w]);
  ok(t.ui().mode === 'draw' && /Photo outline added as 6 members/.test(t.text('toastText')) && t.shown('toast'), 'a line says what was added', t.text('toastText'));
  ok(t.errors.length === 0, 'no errors on the way', t.errors);
  // it solves like any sketch
  t.click('#tools [data-mode="support"]'); t.tapWorld(S.prims[0].pts[0]); t.tapWorld(S.prims[1].pts[0]);
  ok(t.S().supports.length === 2, 'supports go on the corners of the outline', t.S().supports.length);
  t.click('#tools [data-mode="load"]'); t.tapWorld(S.prims[3].pts[0]);
  ok(t.S().ploads.length === 1, 'a load goes on a corner');
  t.click('#bSolve'); await t.wait(400);
  ok(t.ui().mode === 'result' && t.ui().result && t.ui().result.maxDisp > 0 && isFinite(t.ui().result.maxDisp), 'the outline solves as a frame', [t.ui().mode, t.text('toastText')]);
  ok(t.errors.length === 0, 'no errors in the solve', t.errors);
  t.close();

  // ---------- C. more than one object: pick one ----------
  t = start(); await t.wait(120);
  pic = await picture('two');
  t.ph().open(pic.img, pic.pic);
  ok(t.st().step === 'pick' && t.text('phTitle') === 'Pick the object', 'two objects: the app asks which one');
  ok(t.text('phHint') === 'This photo shows 2 objects. Tap the one to use.', 'it says how many it sees', t.text('phHint'));
  ok(t.hidden('phTools') && t.hidden('phNext') && t.hidden('phBack') && t.shown('phOther'), 'nothing to press but the photo, Other photo and Cancel');
  ok(['1', '2'].every((n) => t.texts.slice(-20).indexOf(n) >= 0), 'each object carries its number');
  t.png(path.join(__dirname, 'out/photo-pick.png'), 'phCv');
  t.ptap([8, 8]);
  ok(t.st().step === 'pick' && /Nothing was found at that spot/.test(t.text('phNote')), 'a tap on the background picks nothing', t.text('phNote'));
  const objs = t.st().scan.objects, second = objs[1], cx = (second.box[0] + second.box[2]) / 2, cy = (second.box[1] + second.box[3]) / 2;
  t.ptap([cx, cy]);
  ok(t.st().step === 'correct' && t.st().obj === second, 'a tap on the second object takes that one');
  ok(JSON.stringify(t.st().o) === JSON.stringify(second.outline) && t.st().o !== second.outline, 'its outline is copied for the check');
  ok(t.shown('phBack') && t.shown('phColor'), 'the way back to the choice is open');
  t.click('#phBack');
  ok(t.st().step === 'pick', 'Back returns to the choice');
  const first = objs[0];
  t.ptap([(first.box[0] + first.box[2]) / 2, (first.box[1] + first.box[3]) / 2]);
  ok(t.st().obj === first, 'the other object can be taken instead');
  t.click('#phCancel');
  // disc: one circle
  pic = await picture('disc');
  t.ph().open(pic.img, pic.pic);
  ok(t.st().o.pts.length === 2 && /^2 sides, 2 arcs/.test(t.text('phNote')), 'the round object is a circle of two arcs', t.text('phNote'));
  t.click('#phNext');
  const dia = Math.hypot(t.st().B[0] - t.st().A[0], t.st().B[1] - t.st().A[1]);
  t.setInput('phLen', '12'); t.doc.getElementById('phUnit').value = 'cm';
  t.click('#phNext'); t.click('#ph2d');
  S = t.S();
  ok(S.prims.length === 1 && S.prims[0].kind === 'circle' && S.prims[0].closed && near(S.prims[0].r, 0.06, 1e-9), 'a circle of the given diameter joins the sketch', S.prims[0] && S.prims[0].r);
  ok(near(S.prims[0].c[0], 0.06, 1e-9) && near(S.prims[0].c[1], 0.06, 1e-9) && S.prims[0].pts.length === 64, 'the circle stands at the origin');
  ok(/as 1 member\./.test(t.text('toastText')), 'one member is told as one', t.text('toastText'));
  ok(t.view().s > 600 && t.view().s <= 2000, 'a part of 12 cm is shown large enough to work on', t.view().s);
  // a second outline lands beside the first, and Undo takes only that one away
  pic = await picture('slot');
  t.ph().open(pic.img, pic.pic);
  ok(t.st().step === 'correct' && /^4 sides, 2 arcs/.test(t.text('phNote')), 'the slot has two straight sides and two arcs', t.text('phNote'));
  t.click('#phNext'); t.setInput('phLen', '0.5'); t.doc.getElementById('phUnit').value = 'm'; t.click('#phNext');
  const km = 0.5 / Math.hypot(t.st().B[0] - t.st().A[0], t.st().B[1] - t.st().A[1]), mo = P.toMetres(t.st().o, km);
  t.click('#ph2d');
  S = t.S();
  ok(S.prims.length === 5 && S.prims.filter((p) => p.kind === 'arc').length === 2 && S.prims.filter((p) => p.kind === 'line').length === 2, 'two arcs and two lines are added', S.prims.map((p) => p.kind));
  const added = S.prims.slice(1), ab = box(allPts(added));
  ok(ab.x0 > 0.12 + 1e-9 && near(ab.x0 % 0.25, 0, 1e-9) || near(ab.x0 % 0.25, 0.25, 1e-9), 'it stands to the right of the circle, on the grid', ab.x0);
  const run = P.sample(mo, 96).map((p) => [p[0] + ab.x0, p[1]]);
  const worst = Math.max.apply(null, allPts(added).map((p) => off(p, run)));
  ok(worst < 0.004 * Math.hypot(ab.w, ab.h), 'the arcs bulge the way they do in the photo', worst);
  ok(added.every((p, i) => { const q = added[(i + 1) % 4].pts[0], e = p.pts[p.pts.length - 1]; return near(e[0], q[0], 1e-9) && near(e[1], q[1], 1e-9); }), 'lines and arcs meet end to end');
  t.clickText('#toast', 'Undo');
  ok(t.S().prims.length === 1 && t.S().prims[0].kind === 'circle', 'Undo takes the second outline away and keeps the first');
  ok(t.errors.length === 0, 'no errors with two objects', t.errors);

  // ---------- D. nothing found, a tap that guides, squaring up, cancel ----------
  const blank = { data: new Uint8ClampedArray(200 * 150 * 4).fill(200), width: 200, height: 150 };
  t.ph().open(blank, null);
  ok(t.st().step === 'pick' && /No object stood out/.test(t.text('phHint')), 'an empty photo asks for a tap', t.text('phHint'));
  t.ptap([100, 75]);
  ok(t.st().step === 'pick' && /Nothing was found/.test(t.text('phNote')), 'and says so when the tap finds nothing');
  t.click('#phCancel');
  ok(t.hidden('photo') && t.st() === null && t.S().prims.length === 1, 'Cancel closes and leaves the sketch alone');
  pic = await picture('touch');
  t.ph().open(pic.img, pic.pic);
  ok(t.st().step === 'correct' && t.hidden('phColor'), 'two touching objects come as one outline first');
  const seed = [430, 240];
  {
    const whole = t.st().obj;
    t.ph().state().tap = seed; t.click('#phUndo');   // shows the button the way a tap in the choice would
    ok(t.shown('phColor'), 'after a tap, Only this colour is offered');
    t.click('#phColor');
    ok(t.st().obj !== whole && t.st().obj.picked && t.st().obj.area < whole.area, 'Only this colour keeps the part with the tapped colour', t.st().obj && t.st().obj.area);
    ok(t.shown('phBack'), 'and the whole outline is one step back');
  }
  pic = await picture('plate');
  t.ph().open(pic.img, pic.pic);
  const lean = (o) => Math.max.apply(null, o.pts.map((p, i, arr) => { const q = arr[(i + 1) % arr.length], an = Math.abs(Math.atan2(q[1] - p[1], q[0] - p[0])) % (Math.PI / 2); return Math.min(an, Math.PI / 2 - an); }));
  ok(lean(t.st().o) > 0.03, 'the tilted plate starts tilted', lean(t.st().o));
  t.click('#phSquare');
  ok(lean(t.st().o) < 1e-9, 'Square up sets its sides level and plumb', lean(t.st().o));
  t.click('#phUndo');
  ok(lean(t.st().o) > 0.03, 'undo tilts it back');
  t.click('#phCancel');

  // a busy photo: nothing stands out, so the middle is searched; parts are added by taps
  pic = await picture('room');
  t.ph().open(pic.img, pic.pic);
  {
    const T = truth.room.objects, far = (o, tr) => Math.max.apply(null, o.pts.map((q) => off(q, tr)));
    ok(t.st().step === 'correct' && t.st().obj.picked && /middle of the photo/.test(t.text('phNote')), 'a busy photo starts on what lies in its middle, and says so', t.text('phNote'));
    ok(far(t.st().o, T[0]) < 12, 'which here is the body of the mug', far(t.st().o, T[0]).toFixed(1));
    ok(t.shown('phAdd') && t.text('phAdd') === 'Add a part', 'Add a part is offered');
    const body = t.st().obj, sides = t.st().o.pts.length;
    t.click('#phAdd');
    ok(t.st().adding && t.text('phAdd') === 'Stop adding' && /Tap another part/.test(t.text('phHint')), 'it asks for a tap on another part');
    t.ptap(t.st().o.pts[0]);
    ok(t.st().o.pts.length === sides && t.st().sel === -1, 'while adding, a tap on a corner does not select it');
    t.ptap([330, 259]);
    ok(t.st().obj === body && /already inside/.test(t.text('phNote')), 'a tap inside the outline changes nothing and says why');
    t.ptap([115, 192]);
    ok(t.st().obj === body && /too far from the outline/.test(t.text('phNote')), 'a part that lies apart is not added');
    t.ptap([330, 389]);
    ok(t.st().obj !== body && t.st().adding && /Part added/.test(t.text('phNote')), 'a tap on the base adds the base', t.text('phNote'));
    ok(far(t.st().o, T[2]) < 14 && box(t.st().o.pts).y1 > 400, 'and the outline now runs round body and base', far(t.st().o, T[2]).toFixed(1));
    t.click('#phUndo');
    ok(t.st().obj === body && box(t.st().o.pts).y1 < 400 && t.st().scan.objects.indexOf(body) >= 0, 'Undo takes the added part off again');
    t.ptap([330, 389]);
    ok(t.st().obj !== body && far(t.st().o, T[2]) < 14, 'and the part can be added once more');
    t.click('#phNext');
    ok(t.st().step === 'size' && !t.st().adding, 'going on ends the adding, so the length markers can be moved');
    t.click('#phBack'); t.click('#phAdd');
    ok(t.st().step === 'correct' && t.st().adding, 'back at the outline, adding can be switched on again');
    t.click('#phAdd');
    ok(!t.st().adding && t.text('phAdd') === 'Add a part' && /drag a corner/.test(t.text('phHint')), 'Stop adding goes back to correcting');
    ok(t.hidden('phWider') && t.hidden('phLess'), 'a joined outline offers no Take more or Take less');
    t.click('#phBack');
    ok(t.st().step === 'pick', 'Back leads to the choice');
    ok(t.st().scan.objects.every((o) => !o.picked), 'and gives up the finds made by taps, so a new tap searches afresh');
    t.ptap([115, 192]);
    const stool = t.st().obj, gr = stool.grown;
    ok(t.st().step === 'correct' && stool.box[2] < 180, 'a tap on another thing in the room picks that');
    ok(t.shown('phWider') === (gr.k < gr.n - 1) && t.shown('phLess') === (gr.k > 0), 'Take more and Take less show when there is a wider or a narrower find');
    if (t.shown('phLess')) { t.click('#phLess'); ok(t.st().obj.area < stool.area, 'Take less gives a smaller find'); }
    if (t.shown('phWider')) { const a = t.st().obj.area; t.click('#phWider'); ok(t.st().obj.area > a, 'Take more gives a larger find'); }
  }
  t.click('#phCancel');
  ok(t.errors.length === 0, 'no errors in the side roads', t.errors);
  t.close();

  // ---------- E. a file from the picker ----------
  pic = await picture('plate');
  let fails = false;
  t = start({ before(w) { w.createImageBitmap = () => fails ? Promise.reject(new Error('no')) : Promise.resolve(pic.image); } });
  await t.wait(120);
  const input = t.doc.getElementById('phFile');
  Object.defineProperty(input, 'files', { get: () => [{ name: 'photo.jpg', type: 'image/jpeg' }], configurable: true });
  input.dispatchEvent(new t.win.Event('change', { bubbles: true }));
  ok(t.shown('photo') && t.st().step === 'busy' && /Looking for the object/.test(t.text('phHint')) && t.hidden('phNext') && t.hidden('phOther'), 'a chosen file shows the busy line');
  await t.wait(400);
  ok(t.st() && t.st().step === 'correct' && t.st().o.pts.length === 4, 'the file is read and its plate found', t.st() && t.st().step);
  ok(t.st().W === 640 && t.st().H === 480, 'a small photo keeps its size');
  // cancelled while it reads: nothing opens afterwards
  input.dispatchEvent(new t.win.Event('change', { bubbles: true }));
  t.click('#phCancel');
  await t.wait(400);
  ok(t.hidden('photo') && t.st() === null, 'Cancel while reading stays cancelled');
  fails = true;
  input.dispatchEvent(new t.win.Event('change', { bubbles: true }));
  await t.wait(200);
  ok(t.hidden('photo') && /could not be read as a picture/.test(t.text('toastP')), 'a file that is no picture is told as such', t.text('toastP'));
  ok(t.errors.length === 0, 'no errors with files', t.errors);
  t.close();

  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('TEST CRASH', e); process.exit(2); });
