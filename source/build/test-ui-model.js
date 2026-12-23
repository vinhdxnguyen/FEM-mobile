// From a photo to a 3D model on the built page: the outline with its holes and a typed depth, the sizes that can be changed, turning it, and the model kept on the device.
// The solid itself is tested in source/photo/test-solid.js. usage: NODE_PATH=<folder with jsdom and @napi-rs/canvas>/node_modules node test-ui-model.js   (after build.js)
'use strict';
const fs = require('fs');
const path = require('path');
const { loadImage, createCanvas } = require('@napi-rs/canvas');
const { open } = require('./harness');
const PICS = path.join(__dirname, '..', 'photo', 'pictures');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const RECT = { left: 0, top: 46, right: 390, bottom: 446, width: 390, height: 400, x: 0, y: 46 };
async function picture(name) {
  const im = await loadImage(path.join(PICS, name + '.jpg')), c = createCanvas(im.width, im.height), g = c.getContext('2d'); g.drawImage(im, 0, 0);
  return { img: { data: g.getImageData(0, 0, im.width, im.height).data, width: im.width, height: im.height }, pic: c };
}
function start(o) {
  const t = open(Object.assign({ each: true }, o)), was = t.win.Element.prototype.getBoundingClientRect, el = t.el = (id) => t.doc.getElementById(id);
  t.win.Element.prototype.getBoundingClientRect = function () { return this.id === 'phCv' || this.id === 'phStage' ? RECT : was.call(this); };
  t.x = () => t.api().x; t.X = () => t.x().photo; t.st = () => t.X().state(); t.M = t.win.FEMModelUI; t.F = t.win.FEMSolid; t.P = t.win.FEMPhoto; t.p = () => t.M.state().p;
  t.pev = (type, x, y, id) => {
    const e = new t.win.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x + RECT.left, clientY: y + RECT.top, button: 0 });
    Object.defineProperty(e, 'pointerId', { value: id || 1 }); el('phCv').dispatchEvent(e);
  };
  t.scr = (p) => { const v = t.X().view; return [v.ox + p[0] * v.k, v.oy + p[1] * v.k]; };
  t.tap = (s) => { t.pev('pointerdown', s[0], s[1]); t.pev('pointerup', s[0], s[1]); };
  t.pull = (a, b) => { t.pev('pointerdown', a[0], a[1]); for (let i = 1; i <= 6; i++) t.pev('pointermove', a[0] + (b[0] - a[0]) * i / 6, a[1] + (b[1] - a[1]) * i / 6); t.pev('pointerup', b[0], b[1]); };
  t.type = (id, v) => { el(id).value = String(v); el(id).dispatchEvent(new t.win.Event('change', { bubbles: true })); };
  // a number typed and not yet taken: the browser takes it when the box loses the focus
  t.typing = (id, v) => { const e = el(id); e.focus(); e.value = String(v); e.addEventListener('blur', () => e.dispatchEvent(new t.win.Event('change', { bubbles: true })), { once: true }); };
  const press = t.click; t.click = (q) => { const e = typeof q === 'string' ? t.doc.querySelector(q) : q; e.dispatchEvent(new t.win.MouseEvent('pointerdown', { bubbles: true })); press(e); };   // the finger goes down before the click comes
  t.val = (id) => +el(id).value; t.shown = (id) => !t.hidden(id); t.on = (id) => el(id).classList.contains('on');
  t.pixel = (s) => Array.from(t.canvas('phCv').getContext('2d').getImageData(Math.round(s[0] * 2), Math.round(s[1] * 2), 1, 1).data).slice(0, 3);
  t.toModel = async (name, len) => { const q = await picture(name); t.X().open(q.img, q.pic); t.click('#phNext'); el('phUnit').value = 'mm'; t.setInput('phLen', len); t.click('#phNext'); t.click('#ph3d'); };
  t.boxes = () => [0, 1, 2, 3].filter((i) => t.shown('pmB' + i)).map((i) => el('pmB' + i).firstElementChild.textContent + ' ' + el('pm' + i).value).join('|');
  return t;
}
(async () => {
  // ---------- A. a plate of 300 by 170 mm in a photo that leans by 7 degrees ----------
  let t = start(); await t.wait(100);
  ok(t.M && t.F && t.hidden('phModel') && t.hidden('phKept'), 'the model screen is on the page, and with nothing kept there is no button for it');
  await t.toModel('plate', 300);
  ok(t.st().step === 'model' && t.text('phTitle') === 'Your 3D model' && t.shown('phModel') && t.hidden('phBuild') && t.text('phNext') === 'Done' && t.shown('phBack') && t.hidden('phOther'), '3D model opens the model');
  ok(near(t.val('pmW'), 300, 1.5) && near(t.val('pmH'), 170, 1.5), 'its width and height are the ones of the plate, though the photo leans', t.val('pmW') + ' x ' + t.val('pmH'));
  ok(t.el('pmD').value === '' && t.p().depth === null && /^Turned by 7 degrees to stand level/.test(t.text('phNote')) && /^Type the depth/.test(t.text('phHint')) && /cannot show it/.test(t.text('phHint')), 'the depth is asked for and not guessed', t.text('phHint'));
  t.click('#phNext'); ok(t.st() && t.st().step === 'model' && /Type the depth first/.test(t.text('phNote')) && t.el('phNote').classList.contains('warn') && t.doc.activeElement === t.el('pmD'), 'Done asks for the depth first', t.text('phNote'));
  t.type('pmD', 20);
  ok(t.p().depth === 0.02 && /^Drag to turn/.test(t.text('phHint')), 'a typed depth makes it a solid');
  { const q = t.F.measure(t.M.state().s); ok(q.closed && near(q.volume, 0.3 * 0.17 * 0.02, 0.012 * 0.00102), 'its surface is closed and holds the volume of the plate', q.volume * 1e3 + ' litres');
    ok(/^Volume 1\.0\d litres, solid all through\./.test(t.text('phNote')) && /hollow object.*full block/.test(t.text('phNote')), 'the volume is told, and that a hollow object comes out full', t.text('phNote')); }
  ok(/^Next stage: meshing and solving/.test(t.text('pmStage')) && /not in the app yet/.test(t.text('pmStage')) && !t.buttons('#photo').some((b) => /mesh|solve/i.test(b)), 'it says that meshing comes next, with no button that does nothing');

  // ---------- B. the picture of it ----------
  const mid = () => t.M.screen(0.15, 0, 0.085), side = () => t.M.screen(0.3, 0.01, 0.085);
  { const f = t.pixel(mid()), s = t.pixel(side()), out = t.pixel([12, 12]);
    ok(t.on('pmPhoto'), 'the photo is on');
    ok(Math.max(...s) - Math.min(...s) < 20 && s[0] > 90, 'the side is plain grey', s.join()); ok(out.join() === '11,13,16', 'and beside it is the background', out.join());
    t.click('#pmPhoto'); const g = t.pixel(mid()); ok(!t.on('pmPhoto') && Math.max(...g) - Math.min(...g) < 20 && g[0] > f[0] + 10, 'the photo lies on the front face, and without it the face is the grey of the model', f.join() + ' ' + g.join()); t.click('#pmPhoto'); }
  { const az = t.M.cam.az, el0 = t.M.cam.el; t.pull([200, 200], [260, 180]); ok(t.M.cam.az < az - 0.3 && t.M.cam.el < el0 - 0.1, 'one finger turns it', t.M.cam.az - az);
    t.click('#pmFront'); ok(t.on('pmFront') && near(t.M.cam.az, -Math.PI / 2, 1e-9) && t.M.cam.el === 0, 'Front view looks straight at it');
    const a = t.M.screen(0, 0, 0), b = t.M.screen(0.3, 0, 0), c = t.M.screen(0, 0.02, 0); ok(near(a[1], b[1], 1e-6) && b[0] > a[0] && near(a[0], c[0], 1e-6) && near(a[1], c[1], 1e-6), 'x to the right, the depth away from the eye');
    t.pev('pointerdown', 150, 200, 1); t.pev('pointerdown', 250, 200, 2); t.pev('pointermove', 100, 200, 1); t.pev('pointermove', 300, 200, 2); ok(near(t.M.cam.zoom, 2, 1e-6), 'two fingers zoom', t.M.cam.zoom);
    { const a0 = t.M.cam.az, z0 = t.M.cam.zoom; t.pev('pointerdown', 380, 390, 3); t.pev('pointermove', 382, 391, 3); t.pev('pointerup', 382, 391, 3); t.pev('pointermove', 100, 200, 1); ok(t.M.cam.az === a0 && near(t.M.cam.zoom, z0, 1e-6), 'a third finger that comes and goes changes nothing', t.M.cam.az - a0); }
    t.pev('pointermove', 100, 240, 1); t.pev('pointermove', 300, 240, 2); ok(t.M.cam.dy > 30, 'and move it', t.M.cam.dy); t.pev('pointerup', 100, 240, 1); t.pev('pointerup', 300, 240, 2);
    ok(t.M.state().sel === 'all', 'without picking a side by the way'); t.click('#pmFront'); t.click('#pmFront'); ok(t.M.cam.zoom === 1, 'Front view brings it back whole'); }
  ok(t.errors.length === 0, 'no errors with the plate', t.errors);

  // ---------- C. sizes ----------
  { const w = t.val('pmW'), h = t.val('pmH');
    ok(t.text('pmName') === 'Whole model' && t.boxes() === '' && t.shown('pmAll') && t.hidden('pmOne'), 'nothing is picked at first');
    const n = t.M.state().hist.length; t.type('pmW', 250); ok(near(t.F.box(t.p().o).w, 0.25, 1e-9) && t.val('pmH') === h && !t.el('pmUndo').disabled && t.M.state().hist.length === n + 1, 'a typed width changes the width alone');
    t.click('#pmUndo'); ok(t.val('pmW') === w && t.M.state().hist.length === n, 'Undo takes it back');
    t.click('#pmKeep'); ok(t.on('pmKeep') && /whole outline/.test(t.text('phNote')), 'Keep proportions says what it does', t.text('phNote'));
    t.type('pmW', w / 2); ok(near(t.val('pmH'), h / 2, 0.02) && t.val('pmD') === 20, 'and scales the height with the width, not the depth', t.val('pmH')); t.click('#pmUndo'); t.click('#pmKeep');
    const was = JSON.stringify(t.p()); t.type('pmW', w); ok(JSON.stringify(t.p()) === was && t.M.state().hist.length === n, 'a rounded number left as it was changes nothing');
    t.type('pmW', -5); ok(/above zero/.test(t.text('phNote')) && t.el('phNote').classList.contains('warn') && t.val('pmW') === w && JSON.stringify(t.p()) === was, 'a size that cannot be is refused, said, and the box goes back', t.text('phNote'));
    t.click('#pmNext'); ok(!t.el('phNote').classList.contains('warn') && /^Side 1$/.test(t.text('pmName')) && /^Length \d/.test(t.boxes()) && t.hidden('pmAll') && t.shown('pmOne'), 'the arrows go to the first side, with its length', t.text('pmName') + ' ' + t.boxes());
    t.click('#pmPrev'); t.click('#pmPrev'); ok(t.text('pmName') === 'Side 4', 'and round to the last', t.text('pmName'));
    t.type('pmUnit', 'cm'); ok(near(t.val('pmW'), w / 10, 1e-9) && t.val('pmD') === 2, 'another unit shows the same sizes', t.val('pmW')); t.type('pmD', 3); ok(near(t.p().depth, 0.03, 1e-12), 'and new ones are read in it'); t.type('pmUnit', 'mm');
    t.type('pmD', 101.25); ok(t.el('pmD').value === '101.25' && near(t.p().depth, 0.10125, 1e-12), 'a typed number stays as typed', t.el('pmD').value); t.type('pmD', 1250.4); ok(t.el('pmD').value === '1250.4', 'also a long one', t.el('pmD').value); t.type('pmD', 30);
    // a number still being typed when the finger goes elsewhere
    t.click('#pmNext'); t.typing('pmD', 45); t.click('#pmNext'); ok(t.p().depth === 0.045 && t.text('pmName') === 'Side 1', 'a tap on a button takes the number first, then does its work', t.p().depth + ' ' + t.text('pmName')); t.click('#pmPrev'); t.click('#pmPrev'); while (t.text('pmName') !== 'Whole model') t.click('#pmNext');
    const n2 = t.M.state().hist.length, why = () => /above zero/.test(t.text('phNote')) && t.el('phNote').classList.contains('warn');
    t.typing('pmW', -1); t.tap(t.M.screen(0.15, 0, 0)); ok(why() && t.M.state().sel === 'all', 'a refused number: the tap that closes the keyboard leaves the reason to read', t.text('phNote'));
    t.tap(t.M.screen(0.15, 0, 0)); ok(!why() && /^Side/.test(t.text('pmName')), 'the next tap picks a side'); t.tap([5, 395]);
    t.typing('pmW', -1); t.click('#pmUndo'); ok(why() && t.M.state().hist.length === n2, 'nor does Undo take back an earlier size then'); t.click('#pmUndo'); ok(t.M.state().hist.length === n2 - 1, 'but on the next tap');
    t.typing('pmH', -1); t.click('#phNext'); ok(why() && t.st() && t.st().step === 'model', 'nor does Done leave'); }

  // ---------- D. back to the outline and forward again ----------
  t.type('pmW', 280); t.click('#phBack'); ok(t.st().step === 'build' && t.M.state() === null, 'Back leaves the model');
  t.click('#ph3d'); ok(t.val('pmW') === 280 && t.p().depth > 0, 'which comes back with its typed sizes', t.val('pmW'));
  t.click('#phBack'); t.click('#phBack'); t.setInput('phLen', 600); t.click('#phNext'); t.click('#ph3d'); ok(near(t.val('pmW'), 600, 3) && t.p().depth === 0.03 && /sizes typed before are gone/.test(t.text('phNote')), 'after another known length it starts afresh and keeps the depth', t.val('pmW') + ' ' + t.p().depth + t.text('phNote'));
  t.click('#phBack'); t.click('#phBack'); t.setInput('phLen', 300); t.click('#phNext'); t.click('#ph3d'); ok(near(t.val('pmW'), 300, 1.5) && !/gone/.test(t.text('phNote')), 'and says nothing of sizes where none was typed', t.text('phNote'));
  t.click('#phCancel'); ok(t.hidden('photo') && t.st() === null && t.M.state() === null && t.hidden('phKept') && !t.win.localStorage.getItem('femmobile.model.v1'), 'Cancel keeps nothing');

  // ---------- E. a plate with four holes ----------
  { const q = await picture('flange'); t.X().open(q.img, q.pic); }
  ok(t.st().step === 'correct' && t.st().holes.length === 4 && t.st().holes.every((h) => h.on) && /4 holes marked in blue/.test(t.text('phNote')), 'the check shows the four holes', t.text('phNote'));
  const hole = (i) => t.scr(t.F.middle(t.st().holes[i].o));
  t.tap(hole(1)); ok(!t.st().holes[1].on && /3 of 4 holes/.test(t.text('phNote')), 'a tap leaves one out', t.text('phNote')); t.click('#phUndo'); ok(t.st().holes[1].on, 'Undo takes it in again');
  { const S = t.P.sample(t.st().o, 72), c = t.F.middle(t.st().o), n = t.st().holes.length; let free = null;   // a spot on the plate that is clear of its holes
    for (let y = c[1] - 80; y < c[1] + 80 && !free; y += 6) for (let x = c[0] - 130; x < c[0] + 130 && !free; x += 6) if (t.F.inside(S, x, y) && t.st().holes.every((h) => { const b = t.F.box(h.o); return x < b.x0 - 25 || x > b.x1 + 25 || y < b.y0 - 25 || y > b.y1 + 25; })) free = [x, y];
    t.click('#phHole'); ok(t.text('phHole') === 'Stop holes' && /^Tap a hole/.test(t.text('phHint')), 'Add a hole asks for a tap');
    t.tap(t.scr([5, 5])); ok(/outside the outline/.test(t.text('phNote')) && t.st().holes.length === n, 'a tap outside puts in none');
    t.tap(t.scr(free)); const h = t.st().holes[n]; ok(h && h.on && h.own && t.F.ring(h.o) && Math.hypot(t.F.middle(h.o)[0] - free[0], t.F.middle(h.o)[1] - free[1]) < 1e-6 && /round hole was put in/.test(t.text('phNote')), 'where the photo shows no edge a round hole goes in', t.text('phNote'));
    t.tap(t.scr([free[0] + 1, free[1] + 1])); ok(t.st().holes.length === n + 1 && !t.st().holes[n].on, 'a tap in a marked hole leaves it out, also while adding'); t.click('#phUndo');
    { const b = t.F.box(h.o); t.tap(t.scr([b.x1 + 0.5, free[1]])); ok(t.st().holes.length === n + 1 && /too close|marked already/.test(t.text('phNote')), 'a tap right beside one adds no second', t.text('phNote')); }
    t.click('#phMore'); ok(t.st().holes.length === n + 1, 'another fit of the outline keeps the holes'); t.click('#phUndo'); t.click('#phUndo'); ok(t.st().holes.length === n, 'Undo takes it out'); }
  t.click('#phSquare'); ok(t.st().turns.length === 1 && Math.abs(t.st().turns[0].by) > 0.02, 'squaring up turns the holes with the outline', t.st().turns.length);
  t.click('#phNext'); t.el('phUnit').value = 'mm'; t.setInput('phLen', 340); t.click('#phNext'); ok(/and its 4 holes/.test(t.text('phNote')) && /2D sketch the outline becomes a frame/.test(t.text('phNote')), 'the choice says where the holes go', t.text('phNote'));
  t.click('#ph3d'); t.type('pmD', 12);
  ok(t.p().holes.length === 4 && t.F.measure(t.M.state().s).closed, 'the holes go through the solid', t.p().holes.length);
  const big = () => t.p().holes.reduce((b, h, i, H) => (t.F.box(h).w > t.F.box(H[b]).w ? i : b), 0), c0 = t.F.middle(t.p().holes[big()]);
  t.click('#pmFront'); t.tap(t.M.screen(c0[0], 0, c0[1])); ok(t.text('pmName') === 'Hole ' + (big() + 1) && /^Diameter [\d.]+\|From the left [\d.]+\|From the bottom [\d.]+$/.test(t.boxes()), 'a tap in a hole picks it, with its diameter and its place', t.boxes());
  { const f = t.pixel(t.M.screen(c0[0], 0, c0[1])); ok(f.join() === '11,13,16', 'and one sees through it', f.join()); }
  { const i = big(), k = [t.el('pm0'), t.el('pm1')]; t.type('pm0', 60); ok(near(t.F.box(t.p().holes[i]).w, 0.06, 1e-9) && near(t.F.middle(t.p().holes[i])[0], c0[0], 1e-9), 'its diameter can be typed, round the same middle', t.F.box(t.p().holes[i]).w + ' ' + t.F.middle(t.p().holes[i]) + ' ' + c0);
    t.type('pm1', c0[0] * 1000 + 10); ok(near(t.F.middle(t.p().holes[i])[0], c0[0] + 0.01, 1e-5) && t.hidden('pmPhoto'), 'and its place; the photo, which no longer fits, goes', t.F.middle(t.p().holes[i]) + ' ' + t.text('phNote') + t.hidden('pmPhoto')); t.type('pm1', 1); ok(/over the edge/.test(t.text('phNote')) && k[1].value !== '1', 'a place over the edge is refused', t.text('phNote')); }
  t.tap([5, 395]); ok(t.text('pmName') === 'Whole model', 'a tap beside it drops the pick');
  { const b = t.F.box(t.p().o); t.tap(t.M.screen(b.w / 2, 0, b.h)); ok(/^Side \d$/.test(t.text('pmName')) && /^Length/.test(t.boxes()), 'a tap on an edge picks the side', t.text('pmName')); }
  t.click('#pmFront'); t.tap((() => { const b = t.F.box(t.p().o); return t.M.screen(b.w, 0.006, b.h / 2); })()); ok(/^Side \d$/.test(t.text('pmName')), 'and so does a tap on the wall of a side', t.text('pmName'));
  t.png(path.join(__dirname, 'out/model-flange.png'), 'phCv');

  // ---------- F. kept on the device ----------
  { const S = t.win.Storage.prototype, put = S.setItem; S.setItem = () => { throw new Error('full'); }; t.click('#phNext'); ok(t.st() && t.st().step === 'model' && t.p().holes.length === 4 && /did not let the app keep/.test(t.text('phNote')), 'a browser that keeps nothing: the model stays open, and it says so', t.text('phNote')); S.setItem = put; }
  { const b = t.F.box(t.p().o); t.wide = b.w; t.high = b.h; }
  t.click('#phNext'); const kept = JSON.parse(t.win.localStorage.getItem('femmobile.model.v1'));
  ok(t.hidden('photo') && t.st() === null && kept.part.holes.length === 4 && kept.unit === 'mm' && t.shown('phKept') && t.el('phHome').contains(t.el('phKept')) && t.x().places() === 'photo' && t.text('phKeptTxt') === [t.wide * 1000, t.high * 1000, 12].map((v) => +v.toPrecision(4)).join(' \u00d7 ') + ' mm, 4 holes', 'Done keeps the model and shows it in Photo, with its sizes', JSON.stringify(kept).slice(0, 900) + t.shown('bModel3') + t.st());
  ok(/kept on this device/.test(t.text('toastP')) && t.shown('toastP'), 'and says so', t.text('toastP')); ok(!/data:|blob:/.test(JSON.stringify(kept)) && JSON.stringify(kept).length < 6000, 'the photo is not kept');
  ok(t.S().prims.length === 0, 'nothing is put into the sketch');
  t.click('#bModel3'); ok(t.st().step === 'model' && t.shown('phModel') && t.hidden('phBack') && t.val('pmD') === 12 && t.p().holes.length === 4 && t.hidden('pmPhoto'), 'My 3D model opens it again, without the photo');
  t.type('pmD', 25); t.click('#phCancel'); t.click('#bModel3'); ok(t.val('pmD') === 12, 'Cancel leaves the kept one as it was', t.val('pmD')); t.type('pmD', 25); t.click('#phNext'); t.click('#bModel3'); ok(t.val('pmD') === 25, 'Done keeps the change'); t.click('#phCancel');
  ok(t.errors.length === 0, 'no errors with the holes', t.errors); const store = t.win.localStorage.getItem('femmobile.model.v1');

  // ---------- F2. removed when it is no longer used ----------
  { const KEY = 'femmobile.model.v1', raw = () => t.win.localStorage.getItem(KEY), was = raw(), undo = () => t.el('toastP').querySelector('button');
    t.click('#bModelRm'); ok(raw() === null && t.hidden('phKept') && /removed from this device/.test(t.text('toastP')) && !undo().hidden && undo().textContent === 'Undo', 'Remove takes it off the device at once and offers Undo', t.text('toastP'));
    t.click(undo()); ok(raw() === was && t.shown('phKept') && t.hidden('toastP'), 'Undo brings it back as it was');
    t.click('#bModel3'); ok(t.shown('phRemove'), 'the opened model has Remove too'); t.type('pmD', 77); t.click('#phRemove'); ok(raw() === null && t.hidden('photo') && t.st() === null && t.hidden('phKept') && t.x().places() === 'photo', 'which closes it and leaves none');
    t.click(undo()); ok(raw() === was, 'and Undo brings back the kept one, not the change'); t.click('#bModelRm'); t.click('#pl2'); ok(t.hidden('toastP') && raw() === null, 'leaving Photo ends the Undo, and it stays gone'); t.click('#plP'); ok(t.hidden('phKept') && t.shown('bPhoto') && t.shown('phFile'), 'Photo with nothing kept still offers Add photo');
    const S = t.win.Storage.prototype, rm = S.removeItem; t.win.localStorage.setItem(KEY, was); t.click('#pl2'); t.click('#plP'); ok(t.shown('phKept'), 'a model put back shows again'); S.removeItem = () => { throw new Error('no'); }; t.click('#bModelRm'); ok(t.shown('phKept') && /did not let/.test(t.text('toastP')), 'where the browser refuses, it says so and the model stays in the list', t.text('toastP')); S.removeItem = rm;
    await t.toModel('plate', 300); ok(t.hidden('phRemove'), 'a model fresh from a photo has no Remove: Cancel does that'); t.click('#phCancel'); }

  // ---------- F3. the three places ----------
  { const lit = () => Array.from(t.doc.querySelectorAll('#places button')).filter((b) => b.classList.contains('on') && b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent).join(), app = t.el('app').classList, F3 = t.win.FEMSketch3D, FS = t.win.FEMSketchS, KEY = 'femmobile.place', put = () => t.win.localStorage.getItem(KEY);
    ok(Array.from(t.doc.querySelectorAll('#top #places button')).map((b) => b.textContent).join('|') === '2D|3D|Photo' && t.doc.querySelector('#top').firstElementChild.id === 'places', 'three places at the top left', lit());
    t.click('#pl2'); ok(lit() === '2D' && !app.contains('mph') && put() === null, 'the sketch', lit()); t.click('#plP'); ok(lit() === 'Photo' && app.contains('mph') && put() === 'photo', 'Photo', lit()); t.click('#plP'); ok(lit() === 'Photo', 'a tap on the lit one changes nothing');
    t.click('#pl3'); await t.wait(60); ok(lit() === '3D' && F3.ui.on && !app.contains('mph') && put() === null, '3D opens the floater the first time', lit()); FS.open('pipe'); await t.wait(30); ok(lit() === '3D' && FS.ui.on && !F3.ui.on, 'an example keeps 3D lit', lit());
    t.click('#plP'); ok(lit() === 'Photo' && !FS.ui.on && !F3.ui.on, 'Photo from a 3D screen', lit()); t.click('#pl3'); await t.wait(30); ok(FS.ui.on && FS.state().id === 'pipe', '3D leads back to the example seen last', FS.state().id); t.click('#pl2'); ok(lit() === '2D' && !FS.ui.on, 'and 2D to the sketch');
    t.click('#plP'); t.click('#bMenu'); t.click('#menuTabs [data-tab="how"]'); const how = Array.from(t.doc.querySelectorAll('#menu [data-how]')).filter((d) => !d.hidden); ok(how.length === 1 && how[0].getAttribute('data-how') === 'photo' && /Remove/.test(how[0].textContent) && /Add photo/.test(how[0].textContent), 'How to use there has the steps of Photo');
    t.click('#pl2'); ok(t.hidden('menu') && lit() === 'Photo', 'with the menu open a tap on the bar only closes the menu'); t.click('#bMenu'); t.click('#menuEx [data-exo="plate"]'); await t.wait(30); ok(lit() === '3D' && FS.ui.on && !app.contains('mph') && put() === null, 'an example picked from Photo opens', lit());
    t.click('#plP'); t.click('#bMenu'); t.click('#menuEx [data-ex="portal"]'); ok(lit() === '2D' && t.S().prims.length > 0 && !app.contains('mph'), 'also one of the sketch', lit());
    const n = t.S().prims.length; t.click('#plP'); { const q = await picture('plate'); t.X().open(q.img, q.pic); } t.click('#phNext'); t.setInput('phLen', 3); t.click('#phNext'); t.click('#ph2d'); ok(lit() === '2D' && t.S().prims.length === n + 4 && t.hidden('photo'), 'an outline sent to the sketch shows the sketch', lit()); t.click('#plP'); ok(t.errors.length === 0, 'no errors in the places', t.errors); }

  // ---------- F4. the message with Undo and the menu, an example picked while it is up, and 3D after a reload ----------
  { const KEY = 'femmobile.model.v1', L = t.win.localStorage; L.setItem(KEY, store); t.click('#pl2'); t.click('#plP'); t.click('#bModelRm'); const order = Array.from(t.doc.body.children).map((e) => e.id);
    ok(order.indexOf('menu') < order.indexOf('toastP') && /#menu:not\(\[hidden\]\)~#toastP\{z-index:19\}/.test(t.doc.querySelector('style').textContent.replace(/\s+/g, '').replace(/#menu:not\(\[hidden\]\)~#toast3,#menu:not\(\[hidden\]\)~#toastS,/, '')), 'an open menu lies over the message');
    t.click('#bMenu'); t.click('#menuEx [data-exo="tank"]'); await t.wait(30); ok(t.hidden('toastP') && L.getItem(KEY) === null && t.win.FEMSketchS.ui.on, 'an example picked while Undo is offered ends it');
    t.click('#pl2'); const all = {}; for (let i = 0; i < L.length; i++) all[L.key(i)] = L.getItem(L.key(i)); const u = start({ storage: all }); await u.wait(80); u.click('#pl3'); await u.wait(30); ok(u.win.FEMSketchS.ui.on && u.win.FEMSketchS.state().id === 'tank' && u.errors.length === 0, 'after a reload 3D leads back to the example seen last', u.win.FEMSketchS.state().id); u.close(); t.click('#plP'); }

  // ---------- G. the 3D screens draw as before after it ----------
  t.win.localStorage.setItem('femmobile.model.v1', store); t.win.FEMSketchS.open('plate'); await t.wait(60); t.win.FEMSketchS.draw(); ok(t.win.FEMSketchS.ui.on && t.errors.length === 0, 'the 3D examples open after the model', t.errors); t.win.FEMSketchS.close();
  t.click('#plP'); t.click('#bModel3'); ok(t.st().step === 'model' && t.errors.length === 0, 'and the model after them', t.errors); t.close();

  // ---------- H. the next visit, and a store that holds nonsense ----------
  t = start({ storage: { 'femmobile.model.v1': store } }); await t.wait(80); ok(t.shown('phKept') && t.x().places() === '2d', 'the model is there on the next visit'); t.click('#bModel3'); ok(t.val('pmD') === 25, 'with its sizes'); t.close();
  for (const bad of ['{', '{"v":1,"part":{"v":1,"kind":"extrude","o":{"pts":[[0,0],[1,0]],"sweep":[0,0]},"holes":[],"depth":1}}', '{"v":2}']) { t = start({ storage: { 'femmobile.model.v1': bad } }); await t.wait(60); ok(t.hidden('phKept') && t.errors.length === 0, 'a broken store shows no button: ' + bad.slice(0, 12), t.errors); t.close(); }

  t = start({ storage: { 'femmobile.place': 'photo', 'femmobile.model.v1': store } }); await t.wait(80); ok(t.x().places() === 'photo' && t.shown('phKept'), 'a page dropped while the camera was open comes back to Photo'); t.close();

  // ---------- I. a disc: one size, no straight side ----------
  t = start(); await t.wait(80); await t.toModel('disc', 200); t.type('pmD', 10);
  ok(near(t.val('pmW'), 200, 0.1) && near(t.val('pmH'), 200, 0.1), 'a disc has one diameter', t.val('pmW') + ' x ' + t.val('pmH')); t.type('pmH', 150); ok(near(t.val('pmW'), 150, 0.01), 'which both boxes change', t.val('pmW'));
  ok(near(t.F.volume(t.p()), Math.PI * 0.075 * 0.075 * 0.01, 1e-9), 'and its volume is the one of a cylinder'); t.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
