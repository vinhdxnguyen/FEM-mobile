// Tests of the screen for the plate, shell and solid examples, in the trial page (../preview/index.html).
// NODE_PATH=<folder with jsdom and @napi-rs/canvas> node build/test-ui3s.js
const H = require('./harnessS.js');
let pass = 0, fail = 0;
function ok(c, msg) { if (c) pass++; else { fail++; console.log('FAIL', msg); } }
function near(a, b, tol, msg) { ok(Math.abs(a - b) <= tol * Math.max(1e-300, Math.abs(b)), msg + ' (' + a + ' vs ' + b + ')'); }
/* the tower w/ internal shows no plate from outside, only its cells: where a test picks plates, the tower is the one of plates and beams (test-inwind.js picks inside the other); the elements of the large rotor are too long for a small box round one of them */
const openPlates = (id, small) => H.open(Object.assign({ hash: '#' + id }, id === 'tower' || id === small ? { storage: { 'femmobile3s.v1': JSON.stringify({ v: 1, ov: 3, opt: { [id]: { [id]: 'plain' } } }) } } : {}));
const IDS = ['plate', 'panel', 'roof', 'tank', 'box', 'blade', 'tower', 'rotor', 'turbine', 'hull', 'beam', 'hole', 'pipe'];
const KEY = 'femmobile3s.v1';
function drawn(t) { const b = t.api().buffers(); let n = 0; for (let i = 3; i < b.img.data.length; i += 4) if (b.img.data[i]) n++; return n; }
function sum(t) { const b = t.api().buffers(); let s = 0; for (let i = 0; i < b.img.data.length; i += 7) s = (s * 31 + b.img.data[i]) >>> 0; return s; }
function toast(t) { const e = t.doc.getElementById('toastS'); return e.hidden ? '' : e.textContent; }
async function until(fn, ms) { const t0 = Date.now(); while (Date.now() - t0 < (ms || 15000)) { if (fn()) return true; await new Promise((r) => setTimeout(r, 15)); } return false; }
async function solved(t) { return until(() => !!t.ui().result && !t.api().busy()); }   // a change of value or mesh solves again in the background
function sel(t, q) { return Array.from(t.doc.querySelectorAll(q)); }
function centreU(t, k) { const ex = t.ex(), r = t.ui().result, X = ex.model.X; let best = -1, bd = Infinity; for (let i = 0; i < X.length / 3; i++) { const d = Math.hypot(X[3 * i], X[3 * i + 1]); if (d < bd) { bd = d; best = i; } } return r.U[best * r.nd + (k === undefined ? 2 : k)]; }

(async function () {
  let t, i;

  /* ---------- A. the way in and out ---------- */
  t = H.open({});
  await t.wait(20);
  ok(t.errors.length === 0, 'page loads without errors: ' + t.errors.join(' | '));
  ok(!!t.api() && !t.ui().on, 'the examples screen is off at the start');
  ok(!t.doc.getElementById('app').classList.contains('m3s'), 'no m3s class at the start');
  ok(t.shown('#tools') && !t.shown('#toolsS') && !t.shown('#optsS') && t.doc.querySelector('#places .on').id === 'pl2', 'the 2D tools show and the new ones do not');
  ok(sel(t, '#menu [data-exo]').length === 18, 'eighteen example buttons in the menu');
  ok(sel(t, '#menu [data-ex]').length === 4, 'the four 2D examples are still there');
  ok(/Plates, shells and solids/.test(t.doc.getElementById('menu').textContent), 'the menu has the heading');
  const brand0 = t.doc.querySelector('#top .brand').textContent;
  t.click('#bMenu'); ok(!t.hidden('menu'), 'menu opens');
  t.click('#menu [data-exo="tank"]');
  ok(t.ui().on && t.S().id === 'tank', 'a menu button opens that example');
  ok(t.hidden('menu') && t.hidden('backdrop'), 'the menu closed');
  ok(t.doc.getElementById('app').classList.contains('m3s'), 'm3s class set');
  ok(t.doc.querySelector('#top .brand').textContent === 'Water tank', 'the title shows the example');
  ok(t.shown('#toolsS') && t.shown('#optsS') && t.doc.querySelector('#places .on').id === 'pl3' && t.shown('#bSFit') && t.shown('#bSMenu'), 'the new tools show');
  ok(!t.shown('#tools') && !t.shown('#opts') && !t.shown('#bMenu') && !t.shown('#bUndo'), 'the 2D tools are hidden');
  t.frame();
  const b0 = t.api().buffers();
  ok(b0.rs > 1.8 && b0.bw === Math.round(390 * b0.rs) && b0.bh === Math.round(560 * b0.rs) && b0.bw * b0.bh <= 762000, 'the picture is sharp, within its limit of size (' + b0.bw + 'x' + b0.bh + ')');
  ok(drawn(t) > 50000, 'the tank is drawn (' + drawn(t) + ' pixels)');
  ok(t.texts.indexOf('Sea water to 20 m') >= 0, 'the water load is named');
  t.click('#pl2');
  ok(!t.ui().on && !t.doc.getElementById('app').classList.contains('m3s'), 'Back closes it');
  ok(t.doc.querySelector('#top .brand').textContent === brand0, 'the title is back');
  ok(t.shown('#tools') && !t.shown('#toolsS'), 'the 2D tools are back');
  ok(JSON.parse(t.win.localStorage.getItem(KEY)).open === false, 'closed is remembered');
  ok(t.errors.length === 0, 'no errors so far: ' + t.errors.join(' | '));
  t.close();

  for (const id of IDS) { t = H.open({ hash: '#' + id }); await t.wait(10); ok(t.ui().on && t.S().id === id, 'link #' + id + ' opens it'); ok(t.errors.length === 0, id + ' opens without errors: ' + t.errors.join(' | ')); t.frame(); ok(drawn(t) > 8000, id + ' is drawn (' + drawn(t) + ')'); t.close(); }
  t = H.open({ hash: '#nothing' }); await t.wait(10); ok(!t.ui().on, 'an unknown link opens nothing'); t.close();
  t = H.open({ hash: '#floater', storage: { [KEY]: JSON.stringify({ v: 1, id: 'roof', open: true }) } }); await t.wait(10);
  ok(!t.ui().on && t.win.FEMSketch3D.ui.on, 'the floater link opens the floater, not an example');
  ok(t.shown('#tools3') && !t.shown('#toolsS'), 'the floater tools show');
  t.close();
  t = H.open({ storage: { [KEY]: JSON.stringify({ v: 1, id: 'roof', open: true, level: 0, mesh: false, field: 'u' }) } }); await t.wait(10);
  ok(t.ui().on && t.S().id === 'roof' && t.S().level === 0 && t.S().mesh === false && t.S().field === 'u', 'a saved open example comes back');
  t.close();
  t = H.open({ storage: { [KEY]: '{not json' } }); await t.wait(10); ok(!t.ui().on && t.errors.length === 0, 'broken saved data is ignored'); t.close();
  t = H.open({ hash: '#plate', storage: { [KEY]: JSON.stringify({ v: 1, id: 'plate', cfg: { plate: { sup: { 'Left edge': 'fix', 'Nowhere': 'fix', 'Right edge': 'glue' }, loads: [{ r: 'Plate', k: 'h', v: 5 }, { r: 'Plate', k: 'p', v: 'x' }, { r: 'Plate', k: 'f', v: 5000, d: [0, 0, 9] }, { r: 'Plate', k: 'p', v: 7 }], g: 1, mats: [{ E: -5, nu: 3, rho: 'a', t: 0.05 }] } } }) } });
  await t.wait(10);
  let c = t.cfg();
  ok(c.sup['Left edge'] === 'fix' && !('Nowhere' in c.sup) && !('Right edge' in c.sup), 'saved supports that do not fit are dropped');
  ok(c.loads.length === 1 && c.loads[0].k === 'f' && c.loads[0].v === 5000 && Math.abs(c.loads[0].d[2] - 1) < 1e-12, 'saved loads that do not fit are dropped, a direction is made a unit');
  ok(c.g === 1 && c.mats[0].E === 210e9 && c.mats[0].nu === 0.3 && c.mats[0].t === 0.05, 'saved values out of range go back to the start');
  t.close();

  /* ---------- B. looking round ---------- */
  t = H.open({ hash: '#plate' }); await t.wait(10); t.frame();
  let cam = t.cam(), az0 = cam.az, el0 = cam.el, s0 = cam.s;
  t.drag([100, 300], [200, 340]); ok(Math.abs(cam.az - az0) > 0.5 && Math.abs(cam.el - el0) > 0.2, 'a drag turns the view');
  t.pinch([150, 280], [240, 280], [100, 280], [290, 280]); ok(cam.s > s0 * 1.5, 'a pinch zooms');
  ok(cam.auto === false, 'a zoom by hand is kept');
  t.click('#bSFit'); ok(Math.abs(cam.az - az0) < 1e-9 && Math.abs(cam.el - el0) < 1e-9 && Math.abs(cam.s - s0) < 1e-6 && cam.auto, 'Fit puts the view back');
  t.rawEv('wheel', 1, 200, 280, {}); ok(isFinite(cam.s) && cam.s === s0, 'a wheel event with no amount changes nothing');
  { const e = new t.win.MouseEvent('wheel', { bubbles: true, cancelable: true, clientX: 200, clientY: 332 }); Object.defineProperty(e, 'deltaY', { value: -120 }); t.doc.getElementById('cvS').dispatchEvent(e); }
  ok(cam.s > s0 * 1.2, 'the wheel zooms'); t.click('#bSFit');
  t.frame(); let h1 = sum(t);
  t.click('#tSMesh'); t.frame(); ok(t.S().mesh === false && sum(t) !== h1, 'Mesh switches the element lines off');
  ok(!t.doc.getElementById('tSMesh').classList.contains('on'), 'the Mesh chip shows it');
  t.click('#tSMesh'); t.frame(); ok(t.S().mesh === true && sum(t) === h1, 'and on again, the same picture');
  t.resizeTo(700, 330); t.frame();
  let bb = t.api().buffers(); ok(bb.bw === Math.round(700 * bb.rs) && bb.bh === Math.round(330 * bb.rs), 'a turned phone gets a new picture size');
  let inside = true; for (i = 0; i < t.ex().model.X.length / 3; i += 7) { const p = t.api().screen(i); if (p[0] < 0 || p[0] > 700 || p[1] < 0 || p[1] > 330) inside = false; }
  ok(inside, 'the model is fitted again after turning');
  ok(drawn(t) > 5000, 'and drawn');
  t.close();
  t = H.open({ hash: '#panel' }); await t.wait(10); ok(t.cam().el < 0, 'the stiffened panel starts seen from below'); t.close();

  /* ---------- B2. half size while the model is moved ---------- */
  t = H.open({ hash: '#beam' }); await t.wait(10); t.click('#toolsS [data-ms="load"]'); t.frame();
  {
    const at = (k) => { const b = t.api().buffers(), s = t.surface(), w = Math.round(390 * b.rs), h = Math.round(560 * b.rs); return b.rs === (k === 'half' ? r0 / 2 : r0) && b.bw === w && b.bh === h && s.width === w && s.height === h && b.img.width === w && b.img.data.length === 4 * w * h && b.idb.length === w * h && b.zb.length === w * h && b.idb.some((v) => v > 0); };
    const r0 = t.api().buffers().rs, go = (type, x, y, o) => t.rawEv(type, 1, x, y, o), copy = () => t.api().buffers().idb.slice();
    let c0 = JSON.stringify(t.cam()); go('pointerdown', 100, 300); go('pointermove', 103, 302); ok(at('full'), 'a finger that hardly moves leaves the picture sharp'); go('pointermove', 130, 310); go('pointermove', 150, 320);
    ok(at('half') && JSON.stringify(t.cam()) !== c0, 'while a finger turns the model the picture, its numbers and its depth are at half size'); go('pointerup', 150, 320);
    ok(at('full'), 'and at full size as soon as it lifts'); { const a = copy(); t.frame(); const b = t.api().buffers().idb; ok(a.every((v, k) => v === b[k]), 'drawn afresh at once'); }
    go('pointerdown', 100, 300, { shiftKey: true }); go('pointermove', 120, 310); go('pointermove', 125, 312); ok(at('half'), 'the same while it is moved'); go('pointercancel', 125, 312); ok(at('full'), 'sharp again when the touch is cancelled');
    go('pointerdown', 150, 280); t.rawEv('pointerdown', 2, 240, 280); go('pointermove', 140, 280); ok(at('half'), 'the same in a pinch'); t.rawEv('pointerup', 2, 240, 280); ok(at('full'), 'sharp again when one of the two fingers lifts'); go('pointermove', 180, 300); go('pointerup', 180, 300); ok(at('full'), 'and the finger left down changes nothing');
    t.click('#bSFit'); t.frame(); const f = t.ex().byName['Top'], id = t.ex().regions.indexOf(f) + 1, clear = () => { const b = t.api().buffers(), labs = t.api().labels(); return f.nodes.map((q) => t.api().screen(q)).find((p) => b.idb[Math.floor(p[1] * b.rs) * b.bw + Math.floor(p[0] * b.rs)] === id && !labs.some((l) => p[0] > l.x0 - 4 && p[0] < l.x1 + 4 && p[1] > l.y0 - 4 && p[1] < l.y1 + 4)); };
    let p = clear(); go('pointerdown', p[0], p[1]); ok(at('full'), 'a finger put down leaves the picture sharp'); go('pointerup', p[0], p[1]); ok(at('full') && t.ui().sel === 'Top', 'a tap picks the top face, the picture sharp');
    t.ui().sel = null; t.drag([100, 300], [120, 310]); t.drag([120, 310], [100, 300]); p = clear(); t.tapScreen(p[0], p[1]); ok(t.ui().sel === 'Top', 'and the same after a turn there and back (got ' + t.ui().sel + ')');
    t.click('[data-ms="select"]'); t.click('[data-sw="box"]'); go('pointerdown', 60, 100); go('pointermove', 200, 300); go('pointermove', 330, 460); ok(!!t.ui().box && at('full'), 'a box is drawn over the sharp picture'); go('pointerup', 330, 460); ok(at('full'), 'and stays so');
    t.click('[data-sw="tap"]'); go('pointerdown', 100, 300); go('pointermove', 120, 300); go('pointermove', 125, 300); t.resizeTo(700, 330); { const b = t.api().buffers(); ok(b.rs < 1.2 && b.bw === Math.round(700 * b.rs) && b.idb.length === b.bw * b.bh, 'a phone turned in the middle stays at half size'); } go('pointerup', 125, 300); { const b = t.api().buffers(); ok(b.rs > 1.5 && b.bw === Math.round(700 * b.rs) && b.idb.length === b.bw * b.bh, 'and is sharp after'); }
    ok(t.errors.length === 0, 'no errors: ' + t.errors.join(' | ')); t.close();
  }

  /* in a browser, which can make a picture on memory it is given, the half-size picture lies in the memory of the whole one */
  t = H.open({ hash: '#beam', before(w) { w.ImageData = require('@napi-rs/canvas').ImageData; } }); await t.wait(10); t.frame();
  {
    const b0 = t.api().buffers(), go = (type, x, y) => t.rawEv(type, 1, x, y);
    go('pointerdown', 100, 300); go('pointermove', 130, 310); go('pointermove', 150, 320);
    const b1 = t.api().buffers(); ok(b1.bw < b0.bw && b1.img.data.buffer === b0.img.data.buffer && b1.zb.buffer === b0.zb.buffer && b1.idb.buffer === b0.idb.buffer && b1.idb.some((v) => v > 0), 'there the half-size picture uses the memory of the whole one');
    go('pointerup', 150, 320); const b2 = t.api().buffers(); ok(b2.img === b0.img && b2.zb === b0.zb && b2.idb === b0.idb && b2.idb.some((v) => v > 0), 'and the whole one is back, with no new buffers, when the finger lifts');
    ok(t.errors.length === 0, 'no errors: ' + t.errors.join(' | ')); t.close();
  }

  /* ---------- C. every named edge and face can be picked, in every example ---------- */
  for (const id of IDS) {
    t = H.open({ hash: '#' + id }); await t.wait(10);
    for (const mode of ['support', 'load']) {
      t.click('#toolsS [data-ms="' + mode + '"]'); t.frame();
      ok(t.ui().mode === mode && !t.hidden(mode === 'support' ? 'oSSupport' : 'oSLoad') && t.hidden('oSView'), id + ': ' + mode + ' row shows');
      const want = t.ex().regions.filter((r) => (mode === 'support' ? r.sup.length : r.loads.length) > 0);
      const labels = t.api().labels().slice();
      ok(labels.length > 0, id + ' ' + mode + ': labels to tap (' + labels.length + ' of ' + want.length + ')');
      for (const hbox of labels) {
        t.tapScreen((hbox.x0 + hbox.x1) / 2, (hbox.y0 + hbox.y1) / 2);
        ok(t.ui().sel === hbox.r.name, id + ' ' + mode + ': a tap on the label picks ' + hbox.r.name + ' (got ' + t.ui().sel + ')');
        t.frame();
      }
      for (const lab of labels) ok(lab.x0 >= -9 && lab.x1 <= 399 && lab.y0 >= -1 && lab.y1 <= 561, id + ' ' + mode + ': label ' + lab.r.name + ' is on the screen');
    }
    ok(t.errors.length === 0, id + ' picking: no errors ' + t.errors.join(' | '));
    t.close();
  }
  /* picking on the thing itself, not its label */
  t = H.open({ hash: '#plate' }); await t.wait(10);
  t.click('#toolsS [data-ms="load"]'); t.frame();
  { const X = t.ex().model.X; let n = 0; for (i = 0; i < X.length / 3; i++) if (Math.abs(X[3 * i] - 0.5) < 0.07 && Math.abs(X[3 * i + 1] + 0.5) < 0.07) n = i; const p = t.api().screen(n); t.tapScreen(p[0], p[1]); }
  ok(t.ui().sel === 'Plate', 'a tap on the plate itself picks its face');
  t.click('#toolsS [data-ms="support"]'); t.frame();
  ok(t.ui().sel === null, 'a face that takes no support is dropped when changing to Support');
  { const r = t.ex().byName['Front edge'], a = r.nodes[(r.nodes.length / 3) | 0], p = t.api().screen(a); t.tapScreen(p[0] + 3, p[1] - 6); }
  ok(t.ui().sel === 'Front edge', 'a tap near an edge picks the edge (got ' + t.ui().sel + ')');
  t.tapScreen(8, 8); ok(t.ui().sel === 'Front edge' && /Tap one of the named/.test(toast(t)), 'a tap on nothing keeps the choice and says what to tap');
  t.close();
  t = H.open({ hash: '#beam' }); await t.wait(10);
  t.click('#toolsS [data-ms="load"]'); t.frame();
  { const r = t.ex().byName['Top'], ri = t.ex().regions.indexOf(r), bf = t.api().buffers(), labs = t.api().labels(); let hit = null;
    for (const q of r.nodes) { const p = t.api().screen(q), o = Math.round(p[1] * bf.rs) * bf.bw + Math.round(p[0] * bf.rs); if (bf.idb[o] === ri + 1 && !labs.some((h) => p[0] > h.x0 - 4 && p[0] < h.x1 + 4 && p[1] > h.y0 - 4 && p[1] < h.y1 + 4)) hit = p; }
    ok(!!hit, 'a clear point on the top face was found'); t.tapScreen(hit[0], hit[1]); }
  ok(t.ui().sel === 'Top', 'a tap on a face of a solid picks it (got ' + t.ui().sel + ')');
  t.click('#toolsS [data-ms="support"]'); t.frame();
  ok(t.api().labels().length === 1 && t.api().spot('Built-in end').behind === true && t.texts.slice(-12).indexOf('Built-in end (behind)') >= 0, 'a face on the far side is named at its rim as behind');
  t.cam().az += Math.PI; t.texts.length = 0; t.frame();
  ok(t.api().spot('Built-in end').behind === false && t.texts.indexOf('Built-in end') >= 0 && t.texts.indexOf('Built-in end (behind)') < 0, 'and by its plain name once the view is turned to it');
  t.tapRegion('Built-in end'); ok(t.ui().sel === 'Built-in end', 'where it can be tapped');
  t.close();

  /* ---------- D. supports ---------- */
  t = H.open({ hash: '#plate' }); await t.wait(10);
  t.click('#toolsS [data-ms="support"]'); t.frame();
  ok(!t.hidden('hSSup') && t.hidden('supSBtns'), 'the hint shows until something is picked');
  let lab = t.api().labels().find((q) => q.r.name === 'Left edge'); t.tapScreen((lab.x0 + lab.x1) / 2, (lab.y0 + lab.y1) / 2);
  ok(t.text('selSSup') === 'Left edge' && t.hidden('hSSup') && !t.hidden('supSBtns'), 'the picked edge is named');
  let chips = sel(t, '#supSBtns [data-sup]');
  ok(chips.length === 3 && chips.map((q) => q.textContent).join('|') === 'Free|Simply supported|Fixed', 'its choices: ' + chips.map((q) => q.textContent).join('|'));
  ok(chips[1].classList.contains('on') && !chips[0].classList.contains('on'), 'the present one is marked');
  t.api().solve(); const sag0 = centreU(t); t.click('#toolsS [data-ms="support"]');
  lab = t.api().labels().find((q) => q.r.name === 'Left edge'); t.tapScreen((lab.x0 + lab.x1) / 2, (lab.y0 + lab.y1) / 2);
  t.click('#supSBtns [data-sup="fix"]');
  ok(t.cfg().sup['Left edge'] === 'fix' && sel(t, '#supSBtns [data-sup="fix"]')[0].classList.contains('on'), 'Fixed is set');
  ok(t.ui().result === null, 'a changed support drops the result');
  t.api().solve(); ok(Math.abs(centreU(t)) < Math.abs(sag0) * 0.9, 'a built-in edge makes the plate sag less');
  ok(t.ui().result.checks.length === 0, 'no theory value for a changed set-up');
  t.click('#bSDetails'); ok(/no textbook value/.test(t.text('detSBody')), 'Details says so'); t.click('#detailsS [data-xs]');
  t.click('#toolsS [data-ms="support"]'); t.frame();
  for (const name of ['Left edge', 'Right edge', 'Front edge', 'Back edge']) { lab = t.api().labels().find((q) => q.r.name === name); t.tapScreen((lab.x0 + lab.x1) / 2, (lab.y0 + lab.y1) / 2); t.click('#supSBtns [data-sup="free"]'); t.frame(); }
  ok(Object.keys(t.cfg().sup).length === 0, 'Free takes a support off');
  ok(t.api().solve() === false && toast(t) === t.win.FEMS.MSG.nosupport, 'with nothing held, Solve says to add a support: ' + toast(t));
  ok(t.ui().mode === 'support' && t.ui().result === null, 'and nothing is shown as a result');
  t.close();
  t = H.open({ hash: '#pipe' }); await t.wait(10);
  delete t.cfg().sup['Bottom']; t.api().changed(2);
  ok(t.api().solve() === false && toast(t) === t.win.FEMS.MSG.unstable, 'a model that can slide says so: ' + toast(t));
  t.close();

  /* ---------- E. loads ---------- */
  t = H.open({ hash: '#plate' }); await t.wait(10);
  t.api().solve(); const sagP = centreU(t);
  t.click('#toolsS [data-ms="load"]'); t.frame();
  ok(!t.hidden('hSLoad') && t.hidden('kindS') && t.hidden('valSWrap'), 'the hint shows until something is picked');
  lab = t.api().labels().find((q) => q.r.name === 'Plate'); t.tapScreen((lab.x0 + lab.x1) / 2, (lab.y0 + lab.y1) / 2);
  let kinds = sel(t, '#kindS [data-kind]');
  ok(kinds.map((q) => q.textContent).join('|') === 'None|Pressure|Force' && kinds[1].classList.contains('on'), 'the kinds of load for the plate: ' + kinds.map((q) => q.textContent).join('|'));
  ok(t.doc.getElementById('loadSVal').value === '10' && t.text('loadSUnit') === 'kPa' && t.hidden('dirsS'), 'the pressure shows as 10 kPa');
  t.setInput('loadSVal', '25'); ok(t.cfg().loads[0].v === 25000, 'a typed value is taken');
  t.api().solve(); near(centreU(t), sagP * 2.5, 1e-9, 'the sag follows the pressure');
  t.click('#toolsS [data-ms="load"]'); t.frame(); lab = t.api().labels().find((q) => q.r.name === 'Plate'); t.tapScreen((lab.x0 + lab.x1) / 2, (lab.y0 + lab.y1) / 2);
  t.setInput('loadSVal', ''); ok(t.cfg().loads[0].v === 0, 'an empty box means no load');
  ok(t.api().solve() === false && toast(t) === t.win.FEMS.MSG.noload, 'Solve then asks for a load: ' + toast(t));
  t.setInput('loadSVal', '-4'); ok(t.cfg().loads[0].v === 0, 'a negative value is not taken');
  t.click('#kindS [data-kind="f"]');
  ok(t.cfg().loads.length === 1 && t.cfg().loads[0].k === 'f' && t.cfg().loads[0].v === 100e3 && !t.hidden('dirsS') && t.text('loadSUnit') === 'kN', 'Force starts at 100 kN with a direction');
  ok(sel(t, '[data-ds="2-"]')[0].classList.contains('on'), 'the direction starts downward');
  t.api().solve(); const down = centreU(t); ok(down < 0, 'a downward force pushes the plate down');
  t.click('#toolsS [data-ms="load"]'); t.frame(); lab = t.api().labels().find((q) => q.r.name === 'Plate'); t.tapScreen((lab.x0 + lab.x1) / 2, (lab.y0 + lab.y1) / 2);
  t.click('[data-ds="2+"]'); ok(t.cfg().loads[0].d[2] === 1 && sel(t, '[data-ds="2+"]')[0].classList.contains('on'), 'the direction can be turned');
  t.api().solve(); near(centreU(t), -down, 1e-9, 'and the plate goes the other way');
  near(t.ui().result.load[2], 100e3, 1e-9, 'the whole force is applied');
  t.click('#toolsS [data-ms="load"]'); t.frame(); lab = t.api().labels().find((q) => q.r.name === 'Plate'); t.tapScreen((lab.x0 + lab.x1) / 2, (lab.y0 + lab.y1) / 2);
  t.click('#kindS [data-kind="none"]'); ok(t.cfg().loads.length === 0 && t.hidden('valSWrap') && sel(t, '#kindS [data-kind="none"]')[0].classList.contains('on'), 'None takes the load off');
  t.click('#tSGrav'); ok(t.cfg().g === 1 && t.doc.getElementById('tSGrav').classList.contains('on'), 'Own weight switches on');
  ok(t.api().solve() === true, 'the weight alone is a load');
  near(t.ui().result.load[2], -7850 * 9.81 * 0.02 * 4, 1e-6, 'it is the weight of the plate');
  ok(t.texts.indexOf('Own weight') >= 0 || (t.click('#toolsS [data-ms="view"]'), t.frame(), t.texts.indexOf('Own weight') >= 0), 'the picture says so');
  t.close();
  t = H.open({ hash: '#tank' }); await t.wait(10);
  t.click('#toolsS [data-ms="load"]'); t.frame(); lab = t.api().labels().find((q) => q.r.name === 'Wall'); t.tapScreen((lab.x0 + lab.x1) / 2, (lab.y0 + lab.y1) / 2);
  kinds = sel(t, '#kindS [data-kind]');
  ok(kinds.map((q) => q.textContent).join('|') === 'None|Water|Pressure' && kinds[1].classList.contains('on'), 'the tank wall takes water or pressure: ' + kinds.map((q) => q.textContent).join('|'));
  ok(t.doc.getElementById('loadSVal').value === '20' && /water level/.test(t.text('loadSUnit')), 'the water level shows as 20 m');
  t.api().solve(); const full = t.ui().result.maxU;
  t.click('#toolsS [data-ms="load"]'); t.frame(); lab = t.api().labels().find((q) => q.r.name === 'Wall'); t.tapScreen((lab.x0 + lab.x1) / 2, (lab.y0 + lab.y1) / 2);
  t.setInput('loadSVal', '10'); ok(t.cfg().loads[0].top === 10 && t.cfg().loads[0].k === 'h', 'the level can be lowered');
  t.api().solve(); ok(t.ui().result.maxU < full * 0.6, 'a half-full tank bulges less');
  t.close();
  t = H.open({ hash: '#box' }); await t.wait(10);
  t.click('#toolsS [data-ms="load"]'); t.frame();
  lab = t.api().labels().find((q) => q.r.name === 'End plate'); t.tapScreen((lab.x0 + lab.x1) / 2, (lab.y0 + lab.y1) / 2); t.click('#kindS [data-kind="none"]'); t.frame();
  lab = t.api().labels().find((q) => q.r.name === 'Free end'); t.tapScreen((lab.x0 + lab.x1) / 2, (lab.y0 + lab.y1) / 2);
  kinds = sel(t, '#kindS [data-kind]'); ok(kinds.map((q) => q.textContent).join('|') === 'None|Torque', 'the free end of the box takes a torque');
  t.click('#kindS [data-kind="q"]'); ok(t.cfg().loads.length === 1 && t.cfg().loads[0].k === 'q' && t.cfg().loads[0].v === 1000e3 && t.text('loadSUnit') === 'kN·m', 'Torque starts at 1000 kN·m');
  t.frame(); ok(t.texts.some((q) => /1000 kN·m/.test(q)), 'the torque is drawn with its value');
  ok(t.api().solve() === true, 'the box solves in twist');
  let tw = t.ui().result.checks; ok(tw.length === 1 && /Twist/.test(tw[0].label) && Math.abs(tw[0].diff) < 0.02, 'and its twist agrees with thin-wall theory: ' + (tw[0] ? (tw[0].diff * 100).toFixed(2) + '%' : 'none'));
  t.click('#bSDetails'); ok(/mrad/.test(t.text('detSBody')), 'Details shows the twist in mrad'); t.click('#detailsS [data-xs]');
  t.close();

  /* ---------- F. Solve and Details, every example at its start ---------- */
  for (const id of IDS) {
    t = H.open({ hash: '#' + id, calm: true }); await t.wait(10); t.frame(); const plain = sum(t);
    t.click('#bSSolve'); ok(t.api().busy() && /Solving/.test(toast(t)), id + ': Solve says it is working');
    ok(await until(() => !!t.ui().result), id + ': Solve gives a result');
    const r = t.ui().result;
    ok(t.ui().mode === 'result' && !t.hidden('oSResult') && t.hidden('oSView'), id + ': the result row shows');
    ok(/^Largest stress [\d.]+ MPa$/.test(t.text('resSMax')), id + ': ' + t.text('resSMax'));
    ok(/^shown ×\d+$/.test(t.text('resSScale')), id + ': ' + t.text('resSScale'));
    t.frame(); ok(sum(t) !== plain, id + ': the picture changed');
    ok(t.texts.slice(-12).indexOf('Stress (von Mises)') >= 0, id + ': the colour scale is named');
    ok(r.checks.length > 0 && r.checks.every((q) => Math.abs(q.diff) < 0.04), id + ': agrees with theory: ' + r.checks.map((q) => (q.diff * 100).toFixed(2) + '%').join(', '));
    for (let k = 0; k < 3; k++) ok(Math.abs(r.load[k] + r.react[k]) <= (id === 'turbine' || id === 'hull' ? 1e-4 : 1e-6) * Math.max(1, Math.abs(r.gross || 0), Math.abs(r.load[k])), id + ': load and reaction balance in ' + 'XYZ'[k]);
    ok(r.maxU * t.ui().scale < 0.2 * 1.1 * Math.max(1, 1) * 1e9 && r.maxU * t.ui().scale > 0, id + ': a scale was chosen');
    t.click('#bSDetails');
    ok(!t.hidden('detailsS') && !t.hidden('backdrop') && t.text('detSTitle') === t.ex().title, id + ': Details opens');
    const body = t.text('detSBody');
    ok(sel(t, '#detSBody table')[1].querySelectorAll('tr').length === r.checks.length + 1, id + ': one row for each check');
    ok(sel(t, '#detSBody table')[0].querySelectorAll('tr').length === 9 && /Stress components/.test(body), id + ': a row for each stress component');
    ok(/Largest movement/.test(body) && /Largest stress/.test(body) && /Loads and supports in balance/.test(body) && /unknowns, solved in/.test(body) && /does not show buckling/.test(body), id + ': Details has its parts');
    ok(!/NaN|undefined|Infinity/.test(body), id + ': no broken numbers in Details');
    t.click('#detailsS [data-xs]'); ok(t.hidden('detailsS') && t.hidden('backdrop'), id + ': Details closes');
    /* every stress component: a picture with a colour scale from minus to plus, or the reason it cannot arise */
    const fsel = t.doc.getElementById('resSField');
    ok(fsel.options.length === 10 && fsel.value === 'vm', id + ': the list has movement, von Mises, six components and two principal stresses', fsel.options.length + ' ' + fsel.value);
    for (const c of ['xx', 'yy', 'zz', 'xy', 'yz', 'zx', 'p1', 'p3']) {
      t.setInput('#resSField', 'vm', 'change'); t.setInput('#resSField', c, 'change'); t.texts.length = 0; t.frame();
      const why = r.field.zero(c), nm = { xx: 'σxx', yy: 'σyy', zz: 'σzz', xy: 'τxy', yz: 'τyz', zx: 'τzx', p1: 'σ1', p3: 'σ3' }[c];
      if (why) { ok(t.S().field === 'vm' && fsel.value === 'vm' && toast(t) === why, id + ' ' + c + ': cannot arise, says why: ' + toast(t)); continue; }
      const F = r.field.get(c, t.S().face);
      ok(t.S().field === c && new RegExp('^' + nm + ' -?[\\d.e-]+ to -?[\\d.e-]+ MPa$').test(t.text('resSMax')), id + ' ' + c + ': ' + t.text('resSMax'));
      ok(t.texts.slice(-14).some((q) => q.indexOf(nm + ', ') === 0 && /MPa, plus in tension$/.test(q)) && t.texts.slice(-14).indexOf('0') >= 0, id + ' ' + c + ': a colour scale from minus through 0 to plus', t.texts.slice(-14).join('|'));
      { const top = Math.max(-F.lo, F.hi), sc = t.api().scale(c), q = t.api().hot(c).q, m = Math.max(-sc.d[0], sc.d[1]);
        ok(t.ex().model.solids ? m >= top * (1 - 1e-6) : Math.abs(m - top) <= 1e-6 * m, id + ' ' + c + ': the full range runs to the larger end, of the plates or of the solid cells beside them');
        ok(sc.how === 'auto' && sc.cut === (q > 0 && m > 1.5 * q) && Math.abs(t.ui().maxShown - (sc.cut ? q : m)) <= 1e-6 * m, id + ' ' + c + ': Auto ends at what 99 % of the surface stays below, where a peak stands out', [q, m, t.ui().maxShown].join(' '));
        const says = () => t.texts.some((x) => /^Lowest .*, highest /.test(x)); ok(!says(), id + ' ' + c + ': the scale has its ends alone');
        t.click('#bSPeak'); t.texts.length = 0; t.frame(); ok(says() === sc.cut, id + ' ' + c + ': with Peak on it says what the lowest and the highest are'); t.click('#bSPeak'); t.frame(); }
    }
    if (t.ex().kind === 'shell') {
      t.setInput('#resSField', 'xx', 'change'); t.frame();
      ok(!t.hidden('faceS'), id + ': the face can be picked for a component');
      const top = t.text('resSMax'); t.click('[data-face="-1"]'); t.frame();
      ok(t.S().face === -1 && t.texts.slice(-14).some((q) => /bottom or inner face/.test(q)), id + ': the bottom face is shown and named');
      ok(top !== t.text('resSMax'), id + ': the range follows the face', top + ' / ' + t.text('resSMax'));
      t.click('[data-face="1"]'); t.setInput('#resSField', 'vm', 'change'); ok(t.hidden('faceS'), id + ': no face to pick for von Mises');
    } else ok(t.hidden('faceS'), id + ': no face to pick in a solid');
    t.setInput('#resSField', 'u', 'change'); t.frame();
    ok(/^Largest movement [\d.e-]+ mm$/.test(t.text('resSMax')) && t.texts.slice(-12).indexOf('Movement') >= 0, id + ': Movement colours: ' + t.text('resSMax'));
    const sc = t.ui().scale; t.click('#bSScaleUp'); ok(t.ui().scale > sc, id + ': scale up'); t.click('#bSScaleDown'); t.click('#bSScaleDown'); ok(t.ui().scale < sc, id + ': scale down');
    t.click('#bSReplay'); t.frame();
    /* read a value with a tap */
    const at = r.maxUAt; t.frame();
    if (t.api().visible(at)) { const p = t.api().screen(at); t.tapScreen(p[0], p[1]); ok(t.ui().probe >= 0, id + ': a tap reads a point'); t.frame(); ok(t.texts.slice(-14).some((q) => / mm$/.test(q)) && t.texts.slice(-14).some((q) => / MPa$/.test(q)), id + ': its movement and stress are written'); }
    ok(t.errors.length === 0, id + ' solving: no errors ' + t.errors.join(' | '));
    t.close();
  }

  /* ---------- G. vibration modes ---------- */
  t = H.open({ hash: '#plate', calm: true }); await t.wait(10);
  t.click('#bSModes'); ok(t.api().busy() && /vibration modes/.test(toast(t)), 'Modes says it is working');
  ok(await until(() => !!t.ui().modes), 'Modes finishes');
  let M = t.ui().modes;
  ok(t.ui().mode === 'modes' && !t.hidden('oSModes') && M.list.length === 10 && M.nRigid === 0, 'ten modes of the plate');
  ok(/^Mode 1 of 10: [\d.]+ Hz$/.test(t.text('resSMode')), t.text('resSMode'));
  near(M.list[0].f, M.refs[0], 0.01, 'the first frequency agrees with plate theory');
  ok(M.list.slice(0, 4).every((q, k) => Math.abs(q.f - M.refs[k]) / M.refs[k] < 0.02) && M.list.every((q, k) => Math.abs(q.f - M.refs[k]) / M.refs[k] < 0.08), 'the first four agree within 2 % and all ten within 8 %: ' + M.list.map((q, k) => ((q.f - M.refs[k]) / M.refs[k] * 100).toFixed(1)).join(' '));
  t.frame(); ok(t.texts.slice(-10).indexOf('Peak at unit modal mass') >= 0, 'the colour scale of a mode is named');
  { const pk = M.list[0].peak, lab = t.texts.slice(-10).find((x) => /\u221akg$/.test(x)) || '';
    near(pk, 2 / Math.sqrt(M.mass), 0.02, 'a simply supported plate: peak at unit modal mass is 2/sqrt(total mass) for the first mode');
    near(M.list[0].mgen, 1 / (pk * pk), 1e-9, 'modal mass is 1/peak squared');
    ok(lab === String(+pk.toPrecision(3)) + ' /\u221akg', 'the colour bar ends at the peak value: ' + lab); }
  t.click('#bSModeNext'); ok(t.ui().modeIx === 1 && /^Mode 2 of 10/.test(t.text('resSMode')), 'next mode');
  t.click('#bSModePrev'); t.click('#bSModePrev'); ok(t.ui().modeIx === 9, 'before the first comes the last');
  t.click('#bSAmpUp'); ok(t.ui().amp === 2 && t.text('resSAmp') === 'swing ×2', 'a larger swing'); t.click('#bSAmpDown'); t.click('#bSAmpDown'); ok(t.ui().amp === 0.5, 'a smaller swing');
  t.click('#bSModeList');
  ok(!t.hidden('detailsS') && t.text('detSTitle') === 'Vibration modes' && sel(t, '#detSBody tr.pick').length === 10, 'the list of modes');
  ok(sel(t, '#detSBody tr.cur').length === 1 && /Theory Hz/.test(t.text('detSBody')) && /Total mass 628 kg/.test(t.text('detSBody')) && /Peak 1\/\u221akg/.test(t.text('detSBody')) && /unit modal mass/.test(t.text('detSBody')), 'with theory and the mass: ' + (t.text('detSBody').match(/Total mass [\d,]+ kg/) || [''])[0]);
  t.click(sel(t, '#detSBody tr.pick')[2].firstChild); ok(t.ui().modeIx === 2 && t.hidden('detailsS'), 'a tap on a row shows that mode');
  t.click('#toolsS [data-ms="load"]'); t.frame(); lab = t.api().labels().find((q) => q.r.name === 'Plate'); t.tapScreen((lab.x0 + lab.x1) / 2, (lab.y0 + lab.y1) / 2);
  t.setInput('loadSVal', '5'); ok(!!t.ui().modes, 'a changed load keeps the modes');
  t.click('#bSModes'); ok(t.ui().mode === 'modes' && !t.api().busy(), 'Modes shows them again at once');
  { const el = t.doc.querySelector('#oSModes [data-nm]'); el.value = '20'; el.dispatchEvent(new t.win.Event('change', { bubbles: true })); } ok(t.api().busy(), 'twenty modes can be asked for');
  ok(await until(() => !!t.ui().modes && !t.api().busy()), 'they come');
  ok(t.ui().modes.list.length === 20 && /of 20/.test(t.text('resSMode')), 'twenty modes: ' + t.text('resSMode'));
  ok(t.ui().modes.list.every((q, k) => k === 0 || q.f >= t.ui().modes.list[k - 1].f - 1e-9), 'in rising order');
  t.click('#bSModeList'); ok(sel(t, '#detSBody tr.pick').length === 20, 'and the list has twenty rows'); t.click('#detailsS [data-xs]');
  t.click('#toolsS [data-ms="support"]'); t.frame(); lab = t.api().labels().find((q) => q.r.name === 'Back edge'); t.tapScreen((lab.x0 + lab.x1) / 2, (lab.y0 + lab.y1) / 2);
  t.click('#supSBtns [data-sup="free"]'); ok(t.ui().modes === null, 'a changed support drops the modes');
  t.click('#bSModes'); t.click('#pl2'); await t.wait(200); ok(!t.ui().on && t.ui().modes === null && !t.api().busy(), 'leaving while it works stops the work');
  ok(t.errors.length === 0, 'modes: no errors ' + t.errors.join(' | '));
  t.close();
  t = H.open({ hash: '#beam', calm: true }); await t.wait(10);
  delete t.cfg().sup['Built-in end']; t.api().changed(2);
  ok(t.api().modes() === true, 'modes of a body that is not held');
  M = t.ui().modes; ok(M.nRigid === 6 && M.list.length === 10 && M.list[0].f > 1, 'six ways to move without bending are left out: ' + M.nRigid + ' and ' + M.list.length + ' modes from ' + M.list[0].f.toFixed(1) + ' Hz');
  t.click('#bSModeList'); ok(/6 more ways to move without bending were left out/.test(t.text('detSBody')), 'and the list says so'); t.click('#detailsS [data-xs]');
  t.close();
  for (const id of IDS) {
    t = H.open({ hash: '#' + id, calm: true }); await t.wait(10); t.frame(); const plain = sum(t);
    ok(t.api().modes() === true && t.ui().modes.list.length === 10 && t.ui().modes.list.every((q) => q.f > 0 && isFinite(q.f)), id + ': ten modes, from ' + (t.ui().modes ? t.ui().modes.list[0].f.toPrecision(4) : '?') + ' Hz');
    t.frame(); ok(sum(t) !== plain, id + ': the mode is drawn'); ok(t.errors.length === 0, id + ' modes: no errors ' + t.errors.join(' | '));
    t.close();
  }

  /* ---------- H. the example sheet ---------- */
  t = H.open({ hash: '#plate', calm: true }); await t.wait(10);
  t.click('#bSMenu');
  ok(!t.hidden('menu') && !t.hidden('backdrop') && t.hidden('modelS'), 'the menu opens with the examples');
  ok(sel(t, '#menu [data-exo]').length === 18 && sel(t, '#menu .cur').length === 1 && sel(t, '#menu .cur')[0].textContent === 'Square plate', 'eighteen examples, the present one marked');
  ok(sel(t, '#menu [data-ex]').map((b) => b.textContent).join('|') === 'Cantilever|Portal frame|Ring|Pile in waves' && sel(t, '#menu #b3Ex').length === 1, 'the menu also offers the four 2D examples and the floater');
  ok(sel(t, '#menu [data-how]').filter((d) => !d.hidden).map((d) => d.getAttribute('data-how')).join() === 's' && /Select/.test(t.doc.querySelector('#menu [data-how="s"]').textContent), 'with how to use this screen');
  ok(!/Values you can change|Mesh/.test(sel(t, '#menu [data-how]').filter((d) => d.hidden).reduce((a, d) => a.replace(d.textContent, ''), t.text('menu'))), 'and no values');
  t.click('#menu [data-close]'); ok(t.hidden('menu') && t.hidden('backdrop'), 'Done closes it');
  t.click('#bSParams');
  ok(!t.hidden('modelS') && t.text('exSName') === 'Square plate' && sel(t, '#modelS [data-exs], #modelS [data-exo], #modelS [data-ex2], #modelS [data-ex]').length === 0, 'Parameters opens with the values of this example and no list of examples');
  ok(sel(t, '#oSView .chip').map((b) => b.textContent).join('|') === 'Mesh|Section|Heat|Parameters', 'the View row reads Mesh, Section, Heat, Parameters');
  ok(/256 shell elements with 4 nodes, 289 nodes, [\d,]+ unknowns\./.test(t.text('meshSInfo')), t.text('meshSInfo'));
  ok(sel(t, '[data-lv="1"]')[0].classList.contains('on') && t.doc.getElementById('bSReset').disabled, 'Normal mesh, and nothing to put back yet');
  ok(sel(t, '#matS input').length === 4 && t.doc.querySelector('[data-mat="t0"]').value === '20' && t.doc.querySelector('[data-mat="E"]').value === '210', 'thickness and material can be typed');
  t.click('#modelS [data-xs]'); t.api().solve(); const base = centreU(t);
  { const vis = (q) => { const e = t.doc.querySelector(q); return !!e && !e.closest('[hidden]'); }; ok(t.ui().mode === 'result' && vis('#oSResult [data-par]') && !vis('#bSParams'), 'with a result on screen, Parameters sits in the Solve row'); }
  t.click('#oSResult [data-par]'); ok(!t.hidden('modelS'), 'and opens from there');
  t.setInput('[data-mat="t0"]', '40', 'change');
  ok(t.cfg().mats[0].t === 0.04 && !t.ui().result && /Solving/.test(toast(t)), 'a new thickness is taken, and the solve says so');
  ok(await solved(t), 'the result is worked out again');
  near(centreU(t), base / 8, 0.02, 'twice the thickness, an eighth of the sag');
  ok(!t.doc.getElementById('bSReset').disabled, 'now there is something to put back');
  t.setInput('[data-mat="E"]', '105', 'change'); await solved(t); near(centreU(t), base / 4, 0.02, 'half the stiffness, twice the sag');
  t.setInput('[data-mat="nu"]', '0.6', 'change'); ok(t.cfg().mats[0].nu === 0.3 && /Poisson/.test(toast(t)) && t.doc.querySelector('[data-mat="nu"]').value === '0.3', 'a Poisson ratio out of range is refused');
  t.setInput('[data-mat="rho"]', '0', 'change'); ok(t.cfg().mats[0].rho === 7850, 'a density of nothing is refused');
  t.setInput('[data-mat="t0"]', 'abc', 'change'); ok(t.cfg().mats[0].t === 0.04, 'letters are refused');
  t.click('#bSReset'); ok(t.cfg().mats[0].t === 0.02 && t.cfg().mats[0].E === 210e9 && t.doc.getElementById('bSReset').disabled, 'the starting set-up comes back');
  await solved(t); near(centreU(t), base, 1e-9, 'and its result');
  t.click('[data-lv="0"]'); ok(await solved(t) && t.S().level === 0 && t.ex().model.X.length / 3 < 289, 'a coarser mesh, solved again (' + t.ex().model.X.length / 3 + ' nodes)');
  near(centreU(t), base, 0.03, 'nearly the same sag');
  t.click('[data-lv="2"]'); ok(await solved(t) && t.S().level === 2 && t.ex().model.X.length / 3 > 289, 'a finer mesh (' + t.ex().model.X.length / 3 + ' nodes)');
  near(centreU(t), base, 0.01, 'the same sag again');
  t.click('#modelS [data-xs]'); t.click('#bSMenu'); t.click('#menu [data-exo="hole"]'); ok(t.S().id === 'hole' && t.hidden('menu') && t.hidden('modelS') && t.hidden('backdrop') && t.ui().result === null && t.ui().mode === 'view', 'another example can be picked from the menu');
  ok(t.doc.querySelector('#top .brand').textContent === 'Plate with a hole' && t.S().level === 1, 'its title shows, and it opens at the Normal mesh');
  t.click('#bSMenu'); t.click('#menu [data-exo="plate"]'); ok(t.S().id === 'plate' && t.cfg().mats[0].t === 0.02, 'back to the plate');
  /* each example keeps its own settings */
  t.cfg().sup['Left edge'] = 'fix'; t.api().changed(2); t.api().pick('roof'); t.api().pick('plate'); ok(t.cfg().sup['Left edge'] === 'fix', 'an example keeps its settings while another is looked at');
  t.api().level(2);
  const saved = t.win.localStorage.getItem(KEY); t.close();
  t = H.open({ storage: { [KEY]: saved } }); await t.wait(10);
  ok(t.ui().on && t.S().id === 'plate' && t.S().level === 2 && t.cfg().sup['Left edge'] === 'fix', 'and after closing and opening the app');
  t.api().close(); t.api().open('roof'); ok(t.ui().on && t.S().id === 'roof' && t.S().level === 1, 'another example opened from outside starts at the Normal mesh');
  t.close();

  /* ---------- I. beside the floater and the 2D sketch ---------- */
  t = H.open({ hash: '#roof' }); await t.wait(10);
  t.click('#bSMenu'); t.click('#menu #b3Ex');
  ok(!t.ui().on && t.win.FEMSketch3D.ui.on && t.hidden('menu') && t.shown('#tools3') && !t.shown('#toolsS'), 'the floater opens from the menu');
  ok(!t.hidden('model3') && !t.hidden('m3Ask') && sel(t, '#model3 [data-c3]').length === 4, 'and opens its Parameters at the ready-made cases to start with');
  t.click('#model3 [data-x3]'); ok(t.hidden('model3') && t.hidden('backdrop'), 'Done there keeps the case it had');
  ok(sel(t, '#model3 [data-exo], #model3 [data-ex2], #model3 [data-ex]').length === 0, 'the floater\'s Parameters lists no examples');
  t.click('#b3Menu'); ok(!t.hidden('menu') && sel(t, '#menu [data-how]').filter((d) => !d.hidden).map((d) => d.getAttribute('data-how')).join() === '3d', 'its menu is the same menu, with how to use the floater');
  t.click('#menu [data-exo="roof"]');
  ok(t.ui().on && !t.win.FEMSketch3D.ui.on && t.S().id === 'roof' && t.shown('#toolsS') && !t.shown('#tools3') && t.hidden('menu') && t.hidden('backdrop'), 'and an example picked there opens');
  ok(t.doc.querySelector('#top .brand').textContent === 'Barrel roof', 'with its title');
  t.frame(); ok(drawn(t) > 8000, 'drawn again');
  t.click('#pl2'); ok(!t.ui().on && !t.win.FEMSketch3D.ui.on && t.shown('#tools') && t.doc.querySelector('#top .brand').textContent === brand0, 'Back goes to the 2D sketch');
  t.click('#bMenu'); t.click('#menu [data-ex="cantilever"]'); ok(t.win.FEMSketch.state().prims.length === 1 && t.win.FEMSketch.state().supports.length === 1, 'a 2D example still loads');
  // every menu offers the same full list of examples, and each one opens on its own screen
  const labs = (q) => sel(t, q).map((b) => b.textContent).join("|"), two2 = () => t.win.FEMSketch.state(), F3 = t.win.FEMSketch3D;
  const allEx = labs('#menu [data-ex], #menu #b3Ex, #menu [data-exo]');
  ok(allEx.split('|').length === 23 && /^3D Floater \[beam\]\|Cantilever\|Portal frame\|Ring\|Pile in waves\|3D Floater \[cell\/plate\]\|3D floater w\/ internal\|Wind turbine\|Square plate\|/.test(allEx) && /\|ML Plate\|ML Floater$/.test(allEx), 'the 2D menu lists all twenty-three examples, those of machine learning last in a section of their own: ' + allEx);
  ok(sel(t, '[data-exo]').length === 18 && sel(t, '[data-ex]').length === 4 && sel(t, '#b3Ex').length === 1, 'one list of examples in the whole app');
  t.click('#bMenu'); ok(sel(t, '#menu [data-how]').filter((d) => !d.hidden).map((d) => d.getAttribute('data-how')).join() === '2d' && sel(t, '#menu .cur').length === 0 && !/Elastic modulus/.test(t.text('menu')), 'from the 2D sketch it shows how to use the sketch, and no values');
  t.click('#menu [data-exo="tank"]'); await t.wait(30); t.click('#bSMenu');
  ok(labs('#menu [data-ex], #menu #b3Ex, #menu [data-exo]') === allEx && !t.hidden('menu'), 'the plates, shells and solids screen opens the same menu');
  t.click('#menu [data-ex="portal"]'); await t.wait(30);
  ok(!t.ui().on && !F3.ui.on && t.shown('#tools') && !t.shown('#toolsS') && t.hidden('menu') && t.hidden('backdrop'), 'a 2D example picked on the examples screen goes to the 2D sketch');
  ok(two2().prims.length === 3 && two2().supports.length === 2 && two2().dloads.length === 1 && t.doc.querySelector('#top .brand').textContent === brand0, 'and loads the portal frame there');
  ok(/Example loaded/.test(t.doc.getElementById('toastText').textContent) && !t.hidden('toast') && /"open":false/.test(t.win.localStorage.getItem(KEY)), 'with the 2D message, and the examples screen saved as closed');
  t.click('#bUndo'); ok(two2().prims.length === 1 && two2().supports.length === 1, 'Undo brings back the sketch that was there');
  t.click('#bMenu'); t.click('#b3Ex'); await t.wait(60); t.click('#model3 [data-x3]'); t.click('#b3Menu');
  ok(F3.ui.on && !t.hidden('menu') && sel(t, '#menu .cur').length === 1 && sel(t, '#menu .cur')[0].id === 'b3Ex', 'the floater menu marks the floater as the present example');
  t.click('#menu .cur'); ok(F3.ui.on && t.hidden('menu') && t.hidden('backdrop') && t.hidden('model3'), 'picking the present example only closes the menu');
  t.click('#b3Menu'); t.click('#menu [data-ex="ring"]'); await t.wait(30);
  ok(!F3.ui.on && !t.ui().on && t.shown('#tools') && !t.shown('#tools3') && t.hidden('menu') && t.hidden('backdrop'), 'a 2D example picked in the floater menu goes to the 2D sketch');
  ok(two2().prims.length === 1 && two2().prims[0].kind === 'circle' && /"open":false/.test(t.win.localStorage.getItem('femmobile3d.v1')) && t.doc.querySelector('#top .brand').textContent === brand0, 'and loads the ring there, with the floater saved as closed');
  ok(/Example loaded/.test(t.doc.getElementById('toastText').textContent) && !t.hidden('toast'), 'with the 2D message');
  t.click('#bUndo'); ok(two2().prims.length === 1 && two2().prims[0].kind === 'line', 'Undo brings back the sketch that was there, on this path too');
  t.click('#pl3'); await t.wait(60); t.click('#b3Menu'); t.click('#menu [data-exo="pipe"]'); await t.wait(30);
  ok(t.ui().on && !F3.ui.on && t.S().id === 'pipe' && t.shown('#toolsS') && t.hidden('menu') && t.hidden('backdrop'), 'a solid example picked in the floater menu opens it');
  t.click('#pl2');
  ok(t.errors.length === 0, 'beside the others: no errors ' + t.errors.join(' | '));
  t.close();
  // a link that names a 3D screen loses its ending when a 2D example is picked there, so a reload stays on the 2D sketch
  t = H.open({ hash: '#floater' }); await t.wait(30);
  ok(t.win.FEMSketch3D.ui.on && /#floater/.test(t.win.location.hash), 'the link opens the floater');
  t.click('#b3Menu'); t.click('#menu [data-ex="cantilever"]'); await t.wait(30);
  ok(!t.win.FEMSketch3D.ui.on && !t.ui().on && t.win.location.hash === '' && t.win.FEMSketch.state().prims.length === 1, 'a 2D example from the floater link drops the link ending: ' + t.win.location.hash);
  ok(t.errors.length === 0, 'no errors ' + t.errors.join(' | ')); t.close();
  t = H.open({ hash: '#roof' }); await t.wait(30);
  t.click('#bSMenu'); t.click('#menu [data-ex="ring"]'); await t.wait(30);
  ok(!t.win.FEMSketch3D.ui.on && !t.ui().on && t.win.location.hash === '' && t.win.FEMSketch.state().prims[0].kind === 'circle', 'a 2D example from an example link drops the link ending: ' + t.win.location.hash);
  ok(t.errors.length === 0, 'no errors ' + t.errors.join(' | ')); t.close();
  t = H.open({ hash: '#hole', dark: true }); await t.wait(10); t.frame(); ok(t.ui().on && drawn(t) > 8000 && t.errors.length === 0, 'dark colours work'); t.api().solve(); t.frame(); ok(t.errors.length === 0, 'and a result in dark'); t.close();

  /* ---------- J. points from the review ---------- */
  /* a wide and low stage still shows the model at a useful size */
  for (const [id, w, h] of [['box', 844, 137], ['plate', 568, 115], ['tank', 844, 185]]) {
    t = H.open({ hash: '#' + id, w, h, dpr: 3 }); await t.wait(10); t.frame();
    const X = t.ex().model.X; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (let k = 0; k < X.length / 3; k++) { const q = t.api().screen(k); x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }
    ok(y1 - y0 > 0.5 * h || x1 - x0 > 0.5 * w, id + ' on a ' + w + ' x ' + h + ' stage fills at least half of it (' + (x1 - x0).toFixed(0) + ' x ' + (y1 - y0).toFixed(0) + ')');
    t.close();
  }
  /* the 2D mode animation stops under this screen */
  t = H.open({}); await t.wait(20);
  const F2 = t.win.FEMSketch; t.click('#bMenu'); t.click('#menu [data-ex="cantilever"]'); await t.wait(20); t.click('#bModes'); await until(() => !!F2.ui.modes, 8000); await t.wait(120);
  t.click('#bMenu'); t.click('#menu [data-exo="plate"]'); await t.wait(80);
  let ph = F2.ui.phase; await t.wait(250); ok(t.ui().on && F2.ui.phase === ph, 'a playing 2D mode stops under the examples screen');
  t.win.FEMSketch3D.open(); ok(!t.ui().on && t.win.FEMSketch3D.ui.on && !/m3s/.test(t.doc.getElementById('app').className), 'opening the floater closes the examples screen');
  t.close();
  /* a face under the finger wins over an edge that is only near */
  t = H.open({ hash: '#box' }); await t.wait(10); t.click('#toolsS [data-ms="load"]'); t.frame();
  { const ex = t.ex(), r = ex.byName['End plate'], bf = t.api().buffers(), okL = (q) => q.loads.length > 0; let n = 0, got = 0;
    for (let y = 2; y < 560; y += 3) for (let x = 2; x < 390; x += 3) { const idv = bf.idb[Math.floor(y * bf.rs) * bf.bw + Math.floor(x * bf.rs)]; const b = idv && ex.blocks[idv - 1]; if (!b || r.elems.indexOf(b.e0) < 0) continue; n++; if (t.api().regionAt(x, y, okL) === r) got++; }
    ok(n > 100 && got > 0.6 * n, 'most of the end plate picks the end plate, not the ring round it (' + got + ' of ' + n + ')'); }
  t.close();
  /* jobs: a change stops the modes job only when it changes them, and takes its message down; a finished job leaves the user where they are */
  t = H.open({ hash: '#tank' }); await t.wait(10);
  t.click('#bSModes'); await t.wait(60); ok(t.api().busy() && /vibration/.test(toast(t)), 'Modes starts with a message');
  t.click('#toolsS [data-ms="support"]'); t.tapRegion('Base'); const selB = t.ui().sel;
  await until(() => !t.api().busy(), 30000);
  ok(t.ui().mode === 'support' && t.ui().sel === selB && !!t.ui().modes && /ready/.test(toast(t)), 'finished modes wait while a support is being chosen, and say so');
  t.click('#bSModes'); ok(t.ui().mode === 'modes', 'and Modes shows them');
  t.click('#bSPlay'); ok(!t.ui().play && t.text('bSPlay') === 'Play', 'a mode can be paused'); t.click('#bSPlay'); ok(t.ui().play, 'and played');
  t.cfg().sup = {}; t.cfg().sup.Base = 'fix'; t.api().changed(2); t.click('#bSModes'); await t.wait(60);
  t.cfg().sup.Base = 'pin'; t.api().changed(2); ok(!t.api().busy() && toast(t) === '', 'a change of support stops the job and takes its message down');
  t.click('#bSModes'); await t.wait(60); t.click('#bSSolve'); await until(() => !!t.ui().result, 15000);
  ok(!!t.ui().result && t.ui().mode === 'result' && !t.api().busy(), 'Solve during Modes stops the modes and solves');
  t.close();
  /* the load box and the values sheet */
  t = H.open({ hash: '#plate' }); await t.wait(10); t.click('#toolsS [data-ms="load"]'); t.tapRegion('Plate');
  t.setInput('loadSVal', '2e9'); ok(t.cfg().loads[0].v === 1e9 && /largest value/.test(toast(t)), 'a value above the limit is held at the limit and said');
  t.setInput('loadSVal', '2e9', 'change'); ok(t.doc.getElementById('loadSVal').value === '1000000', 'the box then shows the value in use');
  t.click('#bSParams'); const eBox = t.doc.querySelector('[data-mat="E"]');
  t.setInput('[data-mat="t0"]', '30', 'change'); ok(t.cfg().mats[0].t === 0.03 && t.doc.querySelector('[data-mat="E"]') === eBox, 'a new value keeps the other boxes in place, so the keyboard stays');
  t.setInput('[data-mat="t0"]', '900', 'change'); ok(t.cfg().mats[0].t === 0.03 && t.doc.querySelector('[data-mat="t0"]').value === '30' && /solid and not a shell/.test(toast(t)), 'a plate too thick to be a shell is refused, with the reason');
  t.close();
  /* links and saved data */
  t = H.open({ hash: '#tank' }); await t.wait(10); t.api().pick('pipe'); ok(/#pipe$/.test(t.win.location.href), 'the link follows the example shown'); t.close();
  t = H.open({ storage: { [KEY]: JSON.stringify({ v: 1, id: 'tank', open: true, cfg: [1, 2] }) } }); await t.wait(10); ok(t.ui().on && !Array.isArray(t.S().cfg), 'saved settings that are a list are dropped'); t.close();
  t = H.open({ storage: { [KEY]: JSON.stringify({ v: 1, id: 'tank', open: true, cfg: { tank: { loads: [{ r: 'Wall', k: 'h', v: 5 }] } } }) } }); await t.wait(10);
  { const l = t.cfg().loads.find((q) => q.k === 'h'); ok(!!l && l.v === 1025 * 9.81 && l.top > 0, 'a saved water load gets sea water and its level back'); } t.close();
  /* the roof carries its own weight, so the switch and the modes agree with the test */
  t = H.open({ hash: '#roof' }); await t.wait(10); ok(t.cfg().g === 1 && t.cfg().loads.length === 0, 'the roof starts under Own weight'); t.api().solve();
  near(t.ui().result.load[2] / (15.24 * 7.62 * 80 * Math.PI / 180), -4309, 0.005, 'which is the 4309 Pa of the test'); ok(t.ui().result.checks.length === 1 && Math.abs(t.ui().result.checks[0].diff) < 0.02, 'and still matches the textbook drop');
  t.close();
  /* a modes text with one free way of moving, and the number of modes kept on another example */
  t = H.open({ hash: '#plate' }); await t.wait(10); t.cfg().sup = { 'Left edge': 'ss' }; t.api().changed(2); t.api().modes(); t.click('#bSModeList');
  ok(/1 more way to move without bending was left/.test(t.text('detSBody')), 'one free way of moving reads in the singular');
  t.close();
  t = H.open({ hash: '#panel' }); await t.wait(10); t.api().runModes(20); await until(() => !t.api().busy(), 30000); ok(t.ui().modes.list.length === 20, '20 modes on the panel');
  ok(/symmetry plane/.test((t.click('#bSModeList'), t.text('detSBody'))), 'the panel says its symmetry sides show only mirrored modes');
  t.api().pick('plate'); ok(t.S().nm === 20, 'another example keeps the number of modes'); t.close();
  /* a large sag of a thin plate is flagged */
  t = H.open({ hash: '#plate' }); await t.wait(10); t.cfg().loads[0].v = 100e3; t.api().changed(1); t.api().solve(); ok(/more than its own thickness/.test(toast(t)), 'a plate sagging more than its thickness is flagged'); t.close();

  /* ---------- the section plane ---------- */
  function capPx(t) { const b = t.api().buffers(); let n = 0; for (let i = 0; i < b.idb.length; i++) if (b.idb[i] === 250) n++; return n; }
  function cutNodes(t) { const c = t.S().clip, X = t.ex().model.X, a = c.axis; let lo = Infinity, hi = -Infinity; for (let i = a; i < X.length; i += 3) { lo = Math.min(lo, X[i]); hi = Math.max(hi, X[i]); } const p = lo + c.f * (hi - lo), out = [], kept = []; for (let i = 0; i < X.length / 3; i++) (c.sgn * (X[3 * i + a] - p) > 1e-6 * (hi - lo) ? out : kept).push(i); return { out, kept, p }; }
  t = H.open({ hash: '#beam' }); await t.wait(10); t.frame();
  ok(t.shown('#tSClip') && !t.shown('#clipS'), 'a Section chip shows, and its controls stay hidden while off');
  const cs0 = sum(t);
  ok(capPx(t) === 0, 'no cut faces with the section off');
  t.click('#tSClip'); t.frame();
  ok(t.S().clip.on && t.shown('#clipS'), 'the chip turns the section on and shows its controls');
  ok(capPx(t) > 200, 'a solid shows filled cut faces (' + capPx(t) + ' pixels)');
  ok(sum(t) !== cs0 && drawn(t) > 0, 'the picture changes and is not empty');
  { const cn = cutNodes(t); ok(cn.out.length > 0 && cn.kept.length > 0, 'the plane splits the bar'); ok(cn.out.every((n) => !t.api().visible(n)), 'nodes beyond the plane count as hidden'); }
  ok(/^Section at Y = /.test(t.doc.getElementById('clipSPos').getAttribute('aria-valuetext')), 'the slider says where the section is');
  { const st = t.S().clip; const f0 = st.f; t.click('#bSClipUp'); ok(t.S().clip.f > f0, 'the + button moves the plane'); t.click('#bSClipDn'); near(t.S().clip.f, f0, 1e-9, 'and the - button moves it back'); }
  { const g0 = t.S().clip.sgn; t.click('#bSFlip'); ok(t.S().clip.sgn === -g0, 'Flip keeps the other half'); t.frame(); const cn = cutNodes(t); ok(cn.out.every((n) => !t.api().visible(n)), 'and the hidden nodes follow'); }
  t.click('#clipS [data-cs="0"]'); ok(t.S().clip.axis === 0 && t.S().clip.f === 0.5, 'another axis starts at the middle');
  { const sl = t.doc.getElementById('clipSPos'), lo = +sl.min, hi = +sl.max; ok(hi > lo, 'the slider runs in metres across the model'); t.setInput('clipSPos', String(lo + 0.25 * (hi - lo))); near(t.S().clip.f, 0.25, 1e-9, 'the slider sets the place'); ok(/^Section at X = /.test(sl.getAttribute('aria-valuetext')), 'and says it'); }
  t.frame(); ok(capPx(t) > 50, 'cut faces on an X section too');
  t.api().solve(); await solved(t); t.frame(); ok(t.shown('#clipS') && capPx(t) > 50, 'the section stays on the result, with its cut faces coloured');
  t.api().modes(); await until(() => !!t.ui().modes && !t.api().busy(), 20000); t.frame(); ok(t.shown('#clipS') && capPx(t) > 50, 'and on a mode');
  t.close();
  t = H.open({ storage: { [KEY]: JSON.stringify({ v: 1, id: 'beam', open: true, clip: { on: true, axis: 2, f: 0.3, sgn: -1 } }) } }); await t.wait(10);
  { const c = t.S().clip; ok(c.on && c.axis === 2 && c.f === 0.3 && c.sgn === -1, 'a saved section comes back'); }
  t.close();
  t = H.open({ storage: { [KEY]: JSON.stringify({ v: 1, id: 'beam', open: true, clip: { on: 'yes', axis: 7, f: 9, sgn: 3 } }) } }); await t.wait(10);
  { const c = t.S().clip; ok(c.on === false && c.axis === 1 && c.f === 0.5 && c.sgn === 1, 'bad saved section values are put right'); }
  t.close();
  t = H.open({ hash: '#tank' }); await t.wait(10); t.frame(); const tk0 = drawn(t);
  t.click('#tSClip'); t.frame(); ok(capPx(t) === 0, 'a shell is cut open with no filled faces');
  { const cn = cutNodes(t); ok(cn.out.length > 0 && cn.out.every((n) => !t.api().visible(n)), 'and its nodes beyond the plane are hidden'); }
  ok(drawn(t) > 0.3 * tk0, 'the rest of the tank is still drawn');
  t.click('#tSClip'); t.frame(); ok(!t.shown('#clipS') && drawn(t) === tk0, 'turning it off brings the whole tank back');
  t.close();
  /* a node on the plane is kept, and a flat plate cannot be cut across its thickness */
  t = H.open({ hash: '#beam' }); await t.wait(10); t.click('#tSClip');
  { const st = t.S().clip; st.f = 0; st.sgn = -1; t.click('#bSFlip'); t.frame(); ok(t.S().clip.sgn === 1 && capPx(t) === 0, 'with the plane at an end face and the whole bar kept, nothing is cut'); }
  t.close();
  t = H.open({ storage: { [KEY]: JSON.stringify({ v: 1, id: 'plate', open: true, clip: { on: true, axis: 2, f: 0.5, sgn: 1 } }) } }); await t.wait(10); t.frame();
  ok(t.S().clip.axis !== 2 && drawn(t) > 1000, 'a saved section across the flat plate moves to another axis, so the picture is not blank');
  ok(t.doc.querySelector('#clipS [data-cs="2"]').disabled, 'and the Z button is off for the flat plate');
  t.close();
  for (const id of IDS) { t = H.open({ hash: '#' + id }); await t.wait(10); t.click('#tSClip'); t.frame(); ok(t.errors.length === 0 && drawn(t) > 0, id + ': the section draws without errors'); t.close(); }

  /* the Erase tool: one tap takes a load or a support away, Clear all takes them all, and both can be taken back */
  {
    const names = (t) => t.api().labels().map((h) => h.r.name);
    const undoBtn = (t) => t.doc.getElementById('bSUndo');
    const ca = (t) => t.doc.getElementById('bSClearAll');
    t = H.open({ hash: '#plate' }); await t.wait(10);
    { const tools = sel(t, '#toolsS button').map((b) => b.textContent); ok(tools.join(',') === 'View,Select,Support,Load,Erase,Solve,Modes', 'the plates screen has Select before Support and an Erase tool between Load and Solve (' + tools.join(',') + ')'); }
    const nodes0 = t.ex().model.X.length, mats0 = JSON.stringify(t.cfg().mats), start = JSON.stringify({ sup: t.cfg().sup, loads: t.cfg().loads, g: t.cfg().g });
    t.click('[data-ms="erase"]'); t.frame();
    ok(t.ui().mode === 'erase' && t.shown('#oSErase') && !t.shown('#oSView') && !t.shown('#oSSupport') && !t.shown('#oSLoad') && !t.shown('#clipS'), 'Erase shows its own row and no other');
    ok(/remove its load or support/.test(t.text('oSErase')) && ca(t).textContent === 'Clear all' && ca(t).classList.contains('danger'), 'the row says what a tap does and holds Clear all');
    ok(t.doc.querySelector('[data-ms="erase"]').classList.contains('on') && !t.doc.querySelector('[data-ms="view"]').classList.contains('on'), 'the Erase button is lit');
    ok(names(t).sort().join() === 'Back edge,Front edge,Left edge,Plate,Right edge', 'everything that carries a load or a support is named (' + names(t).join() + ')');
    ok(t.texts.slice(-14).indexOf('load') >= 0 && t.texts.slice(-14).filter((x) => x === 'Simply supported').length === 4, 'each name says what it carries');
    t.tapScreen(4, 300); ok(/Tap a named edge or face/.test(toast(t)) && !undoBtn(t) && t.cfg().loads.length === 1, 'a tap beside everything changes nothing and says what to tap');
    t.tapRegion('Plate');
    ok(t.cfg().loads.length === 0 && Object.keys(t.cfg().sup).length === 4, 'a tap on the loaded plate takes its load away and leaves the supports');
    ok(/^Load removed from plate\.Undo$/.test(toast(t)) && !!undoBtn(t) && t.doc.getElementById('toastS').classList.contains('act'), 'and says so, with an Undo that can be pressed (' + toast(t) + ')');
    t.tapScreen(4, 300); ok(!!undoBtn(t), 'a tap beside everything leaves the Undo on show');
    ok(t.ui().mode === 'erase', 'the Erase tool stays in hand');
    t.frame(); ok(names(t).indexOf('Plate') < 0 && names(t).length === 4, 'the plate is no longer offered');
    ok(JSON.parse(t.win.localStorage.getItem(KEY)).cfg.plate.loads.length === 0, 'the change is saved');
    t.click('#bSUndo');
    ok(JSON.stringify({ sup: t.cfg().sup, loads: t.cfg().loads, g: t.cfg().g }) === start && /^Brought back\.$/.test(toast(t)) && !undoBtn(t) && !t.doc.getElementById('toastS').classList.contains('act'), 'Undo brings the load back');
    ok(JSON.parse(t.win.localStorage.getItem(KEY)).cfg.plate.loads.length === 1, 'and that is saved too');
    t.tapRegion('Left edge');
    ok(!t.cfg().sup['Left edge'] && Object.keys(t.cfg().sup).length === 3 && t.cfg().loads.length === 1 && /^Support removed from left edge\.Undo$/.test(toast(t)), 'a tap on a held edge takes its support away (' + toast(t) + ')');
    t.tapRegion('Right edge'); t.click('#bSUndo');
    ok(!t.cfg().sup['Left edge'] && t.cfg().sup['Right edge'] === 'ss' && /^Brought back\.Undo$/.test(toast(t)), 'Undo takes back the last erase, and offers the one before');
    t.click('#bSUndo'); ok(t.cfg().sup['Left edge'] === 'ss' && !undoBtn(t), 'a second Undo takes back the one before');
    t.tapRegion('Left edge'); await t.wait(3700); ok(!!undoBtn(t), 'the Undo stays longer than a plain message');
    await t.wait(3500); ok(toast(t) === '' && !t.cfg().sup['Left edge'], 'and goes after about seven seconds, with the erase kept');
    /* Clear all */
    const before = JSON.stringify({ sup: t.cfg().sup, loads: t.cfg().loads, g: t.cfg().g });
    t.click('#bSClearAll');
    ok(ca(t).textContent === 'Tap again to clear' && ca(t).classList.contains('on') && t.cfg().loads.length === 1, 'the first tap on Clear all only asks');
    t.click('#bSClearAll'); ok(t.cfg().loads.length === 1 && ca(t).classList.contains('on'), 'a double tap is not a yes');
    t.tapScreen(4, 300); ok(ca(t).textContent === 'Clear all' && !ca(t).classList.contains('on') && t.cfg().loads.length === 1, 'a touch on the picture calls it off');
    t.click('#bSClearAll'); t.doc.getElementById('cvS').dispatchEvent(new t.win.WheelEvent('wheel', { deltaY: 10, bubbles: true, cancelable: true })); ok(!ca(t).classList.contains('on'), 'so does the wheel');
    t.click('#bSClearAll'); t.click('#bSFit'); ok(!ca(t).classList.contains('on'), 'and Fit');
    t.click('#bSClearAll'); t.click('[data-ms="load"]'); ok(!ca(t).classList.contains('on') && ca(t).textContent === 'Clear all', 'and another tool');
    t.click('[data-ms="erase"]'); t.click('#bSClearAll'); t.click('#bSParams'); ok(!ca(t).classList.contains('on'), 'and Parameters'); t.click('#modelS [data-xs]');
    t.click('[data-ms="erase"]'); t.click('#bSClearAll'); await t.wait(3650); ok(!ca(t).classList.contains('on') && t.cfg().loads.length === 1, 'and waiting');
    t.click('#bSClearAll'); await t.wait(450); t.click('#bSClearAll');
    ok(Object.keys(t.cfg().sup).length === 0 && t.cfg().loads.length === 0 && t.cfg().g === 0, 'the second tap removes every support and load');
    ok(/^All supports and loads removed\.Undo$/.test(toast(t)) && ca(t).textContent === 'Clear all' && !ca(t).classList.contains('on'), 'and says so, with Undo');
    ok(t.ex().model.X.length === nodes0 && JSON.stringify(t.cfg().mats) === mats0 && t.ui().mode === 'erase', 'the mesh, the thickness and the material stay');
    t.frame(); ok(names(t).length === 0 && t.errors.length === 0, 'nothing is left to tap');
    { const sv = JSON.parse(t.win.localStorage.getItem(KEY)).cfg.plate; ok(Object.keys(sv.sup).length === 0 && sv.loads.length === 0, 'the empty set-up is saved'); }
    t.click('#bSParams'); ok(!t.doc.getElementById('bSReset').disabled, 'Parameters offers the starting set-up');
    t.click('#bSUndo'); ok(JSON.stringify({ sup: t.cfg().sup, loads: t.cfg().loads, g: t.cfg().g }) === before, 'Undo brings them all back');
    t.click('#bSReset'); t.click('[data-ms="erase"]'); t.click('#bSClearAll'); await t.wait(450); t.click('#bSClearAll'); t.click('#bSParams'); t.click('#bSUndo');
    ok(t.doc.getElementById('bSReset').disabled, 'an Undo with the menu open puts the menu right as well'); t.click('#modelS [data-xs]');
    t.tapRegion('Left edge'); t.click('#bSUndo');
    t.click('#bSClearAll'); await t.wait(450); t.click('#bSClearAll'); ok(!!undoBtn(t), 'cleared again');
    t.click('[data-ms="load"]'); t.click('#tSGrav'); ok(!undoBtn(t) && t.cfg().g === 1, 'a later change ends the Undo');
    t.click('#tSGrav'); t.click('[data-ms="erase"]');
    t.click('#bSClearAll'); ok(/^Nothing to clear\.$/.test(toast(t)) && !ca(t).classList.contains('on'), 'with nothing left Clear all says so');
    t.tapScreen(200, 300); ok(/nothing left to erase/.test(toast(t)), 'and so does a tap');
    t.click('#bSSolve'); await until(() => !t.api().busy()); ok(t.errors.length === 0 && !t.ui().result && t.doc.getElementById('toastS').classList.contains('warn') && !/^Solving/.test(toast(t)), 'Solve on the bare plate gives a warning and no error (' + toast(t) + ')');
    t.click('#bSParams'); ok(!t.doc.getElementById('bSReset').disabled, 'Back to the starting set-up is on offer after a clear'); t.click('#bSReset');
    ok(JSON.stringify({ sup: t.cfg().sup, loads: t.cfg().loads, g: t.cfg().g }) === start, 'and brings the textbook case back');
    /* an Undo does not outlive a change of example or mesh */
    t.click('[data-ms="erase"]'); t.tapRegion('Plate'); ok(!!undoBtn(t), 'erased once more');
    t.api().pick('beam'); ok(toast(t) === '' && t.cfg().loads.length === 1, 'another example takes the Undo down');
    t.api().pick('plate'); ok(t.cfg().loads.length === 0, 'the plate kept its erased load');
    t.click('[data-ms="erase"]'); t.tapRegion('Back edge'); t.api().level(0); ok(toast(t) === '' && !t.cfg().sup['Back edge'], 'another mesh takes the Undo down too');
    t.close();
    /* own weight, a face that carries both, and a result on show */
    t = H.open({ hash: '#roof' }); await t.wait(10); t.click('[data-ms="erase"]'); t.frame();
    ok(t.cfg().g === 1 && names(t).sort().join() === 'Left end,Right end', 'the roof starts with its own weight and two held ends');
    ok(t.shown('#bSNoGrav') && t.text('bSNoGrav') === 'Remove own weight', 'the Erase row offers to remove the own weight');
    t.tapScreen(40, 22); ok(t.cfg().g === 1, 'a tap at the top left of the picture does not remove it');
    t.click('#bSNoGrav'); ok(t.cfg().g === 0 && /^Own weight removed\.Undo$/.test(toast(t)) && Object.keys(t.cfg().sup).length === 2 && !t.shown('#bSNoGrav'), 'its button removes it and then goes');
    t.click('#bSUndo'); ok(t.cfg().g === 1 && t.shown('#bSNoGrav'), 'and Undo brings both back');
    t.tapRegion('Left end'); t.tapRegion('Right end'); await t.wait(7200); t.tapScreen(200, 300); ok(/Only the own weight is left/.test(toast(t)), 'with only the weight left, a miss says where to tap');
    t.click('#bSClearAll'); await t.wait(450); t.click('#bSClearAll'); ok(t.cfg().g === 0, 'Clear all switches the own weight off as well');
    t.close();
    t = H.open({ hash: '#hole' }); await t.wait(10);
    t.cfg().loads.push({ r: 'Left end', k: 'f', v: 5e5, d: [1, 0, 0] }); t.api().changed(1);
    t.click('[data-ms="erase"]'); t.frame(); ok(t.texts.slice(-20).indexOf('load and support') >= 0, 'a face that carries both says so');
    t.tapRegion('Left end'); ok(t.cfg().sup['Left end'] === 'fix' && !t.cfg().loads.some((l) => l.r === 'Left end'), 'its load goes with the first tap');
    t.tapRegion('Left end'); ok(!t.cfg().sup['Left end'] && /^Support removed from left end\.Undo$/.test(toast(t)), 'and its support with the second');
    t.click('#bSUndo'); ok(t.cfg().sup['Left end'] === 'fix' && !t.cfg().loads.some((l) => l.r === 'Left end'), 'Undo brings the support back');
    t.click('#bSUndo'); ok(t.cfg().loads.some((l) => l.r === 'Left end' && l.v === 5e5), 'and once more the load');
    t.close();
    t = H.open({ hash: '#beam' }); await t.wait(10); t.api().solve(); await solved(t);
    ok(t.ui().mode === 'result', 'a result is on show');
    t.click('[data-ms="erase"]'); t.frame(); ok(t.ui().mode === 'erase' && names(t).sort().join() === 'Built-in end,Free end', 'Erase works from a result');
    t.tapRegion('Free end'); ok(!t.ui().result && t.ui().mode === 'erase' && t.cfg().loads.length === 0, 'erasing the load takes the old result away');
    t.click('#bSUndo'); t.api().modes(); await until(() => !!t.ui().modes && !t.api().busy(), 20000); t.click('[data-ms="erase"]');
    t.tapRegion('Free end'); ok(!!t.ui().modes, 'the vibration modes do not depend on a load, so they stay');
    t.click('#bSUndo'); ok(!!t.ui().modes && t.cfg().loads.length === 1, 'and stay when the load comes back');
    t.tapRegion('Free end'); t.tapRegion('Built-in end'); ok(!t.ui().modes, 'erasing a support takes them away');
    /* modes worked out in the background leave an Undo alone */
    t.click('#bSUndo'); t.click('#bSUndo'); t.click('[data-ms="view"]'); t.click('#bSModes'); t.click('[data-ms="erase"]'); t.tapRegion('Free end');
    await until(() => !!t.ui().modes && !t.api().busy(), 20000); ok(!!undoBtn(t) && /^Load removed from free end\.Undo$/.test(toast(t)), 'modes that finish in the background leave the Undo on show (' + toast(t) + ')');
    t.close();
    t = H.open({ hash: '#box' }); await t.wait(10); t.click('[data-ms="erase"]'); t.frame();
    ok(names(t).indexOf('Free end') < 0 && names(t).sort().join() === 'Built-in end,End plate', 'a load with no value is not offered');
    t.click('#bSClearAll'); await t.wait(450); t.click('#bSClearAll'); ok(t.cfg().loads.length === 0, 'but Clear all removes it too');
    t.close();
    for (const id of IDS) { t = H.open({ hash: '#' + id, dark: id === 'tank' }); await t.wait(10); t.click('[data-ms="erase"]'); t.frame(); ok(t.errors.length === 0 && drawn(t) > 0 && names(t).length > 0, id + ': Erase draws without errors'); t.close(); }
    /* the other two screens keep their own messages */
    t = H.open({ hash: '#plate' }); await t.wait(10); t.click('[data-ms="erase"]'); t.tapRegion('Plate'); t.click('#pl2');
    ok(t.hidden('toastS') && !t.doc.getElementById('app').classList.contains('m3s'), 'leaving for the 2D sketch takes the message down');
    t.close();
  }

  /* ---------- P. Select (node, edge, face; tap or box), then hold or load the selection; forces along a vector; wind ---------- */
  {
    const X = (t) => t.win.FEMSX, scrOf = (t, nodes) => { const q = nodes.map((n) => t.api().screen(n)); return [q.reduce((a, b) => a + b[0], 0) / q.length, q.reduce((a, b) => a + b[1], 0) / q.length]; };
    const tot = (t) => X(t).conditions(t.ex(), Object.assign({}, t.cfg(), { loads: [], g: 0 })).total;
    const nsel = (t) => t.ui().sels[t.ui().sf].length, selTxt = (t) => [...t.doc.querySelectorAll('.selC')].filter((e) => !e.hidden).map((e) => e.textContent)[0] || '';
    const pickSel = (t, f) => { t.click('[data-ms="select"]'); t.click('[data-sf="' + f + '"]'); t.frame(); };
    t = H.open({ hash: '#plate' }); await t.wait(10);
    ok(sel(t, '#toolsS [data-ms]').map((b) => b.textContent).join() === 'View,Select,Support,Load,Erase', 'Select sits between View and Support');
    pickSel(t, 'n');
    ok(t.shown('#oSSelect') && sel(t, '#oSSelect [data-sf]').map((b) => b.textContent).join() === 'Node,Edge,Face' && sel(t, '#oSSelect [data-sw]').map((b) => b.textContent).join() === 'Tap,Box', 'Select has the Node, Edge and Face filter and Tap or Box');
    ok(/Tap nodes to select them/.test(selTxt(t)), 'with nothing selected it says what to do (' + selTxt(t) + ')');
    const ex = t.ex(), c0 = X(t).nearestNode(ex, [0, 0, 0]), s0 = t.api().screen(c0);
    t.tapScreen(s0[0], s0[1]);
    ok(nsel(t) === 1 && selTxt(t) === 'Node at x 0, y 0, z 0 m' && t.cfg().pts.length === 0, 'a tap selects the centre node and puts nothing on it yet');
    t.tapScreen(s0[0], s0[1]); ok(nsel(t) === 0, 'a second tap drops it');
    t.tapScreen(s0[0], s0[1]); ok(nsel(t) === 1, 'and a third selects it again');
    /* Load the selection */
    t.click('[data-ms="load"]'); t.frame();
    ok(t.doc.querySelector('#pkS [data-pk="sel"]').classList.contains('on') && !t.hidden('kindP') && t.hidden('kindS'), 'Load opens on the selection when there is one');
    ok(sel(t, '#kindP button').map((b) => b.textContent).join() === 'None,Point force', 'a node takes a point force');
    t.click('[data-pkind="load"]'); let P = t.cfg().pts;
    ok(P.length === 1 && P[0].t === 'n' && Math.hypot(...P[0].at) < 1e-9 && P[0].v === 10e3 && P[0].d.join() === '0,0,-1', 'it puts 10 kN down on the centre node');
    ok(t.text('pickSUnit') === 'kN' && t.doc.getElementById('pickSVal').value === '10', 'in kN');
    ok(t.doc.querySelector('[data-pd="n"]').hidden && t.doc.querySelector('[data-pd="w"]').hidden && t.doc.querySelector('[data-pd="2-"]').classList.contains('on'), 'a node has no Normal or Wind; −Z is on');
    t.setInput('pickSVal', '100'); ok(t.cfg().pts[0].v === 100e3, 'a typed value is taken');
    t.click('[data-pd="vec"]'); ok(!t.hidden('vecP') && t.text('pvLbl') === 'Direction', 'Vector opens the three boxes');
    t.setInput('pv0', '1'); t.setInput('pv1', '1'); t.setInput('pv2', '0');
    ok(t.cfg().pts[0].d.join() === '1,1,0', 'the vector (1, 1, 0) is taken');
    ok(t.text('pvComp') === '= X 70.7, Y 70.7, Z 0 kN', 'its X, Y and Z parts show (' + t.text('pvComp') + ')');
    let T = tot(t); near(T[0], 100e3 / Math.SQRT2, 1e-9, 'the force along x is 70.71 kN'); near(T[1], 100e3 / Math.SQRT2, 1e-9, 'and along y'); ok(Math.abs(T[2]) < 1e-6, 'and nothing along z');
    t.setInput('pv0', '0'); t.setInput('pv1', '0'); ok(/not 0/.test(t.text('pvComp')) && t.cfg().pts[0].d.join() === '0,1,0', 'a zero vector is not taken while typing (the last good one was (0, 1, 0))');
    t.setInput('pv1', '0', 'change'); ok(/points nowhere/.test(toast(t)) && t.doc.getElementById('pv1').value === '1', 'and is refused when the typing ends, the boxes go back');
    t.tapScreen(s0[0], s0[1]); ok(nsel(t) === 0 && t.cfg().pts.length === 1 && t.hidden('kindP'), 'in Load a tap drops the node from the selection, its load stays');
    t.tapScreen(s0[0], s0[1]); ok(nsel(t) === 1 && t.cfg().pts.length === 1 && t.doc.getElementById('pickSVal').value === '100', 'and a tap selects it again with its load shown');
    t.click('[data-pd="0+"]'); ok(t.cfg().pts[0].d.join() === '1,0,0' && t.hidden('vecP'), 'an axis chip ends the vector');
    t.api().solve(); await solved(t); ok(t.ui().result && t.errors.length === 0, 'it solves with the point force');
    ok(!t.ui().result.checks || t.ui().result.checks.length === 0, 'the textbook check is not offered with a placed load');
    /* an element edge */
    pickSel(t, 'e'); ok(nsel(t) === 0, 'Edge has its own selection');
    const L = X(t).pickList(ex), M = ex.model.X;
    let ei = -1; for (let i = 0; i < L.edges.length; i += 2) { const a = L.edges[i], b = L.edges[i + 1]; if (Math.abs(M[3 * a]) < 0.3 && Math.abs(M[3 * b]) < 0.3 && Math.abs(M[3 * a + 1] - 0.5) < 0.3 && Math.abs(M[3 * a + 1] - M[3 * b + 1]) < 1e-9) { ei = i; break; } }
    const ea = L.edges[ei], eb = L.edges[ei + 1], len = Math.hypot(M[3 * ea] - M[3 * eb], M[3 * ea + 1] - M[3 * eb + 1]), se = scrOf(t, [ea, eb]);
    t.tapScreen(se[0], se[1]); ok(nsel(t) === 1 && /^Element edge at/.test(selTxt(t)), 'a tap selects an element edge');
    t.click('[data-ms="load"]'); t.click('[data-pkind="load"]'); P = t.cfg().pts;
    ok(P.length === 2 && P[1].t === 'e' && t.text('pickSUnit') === 'kN/m', 'a line load goes on it, in kN/m');
    T = tot(t); near(T[2], -10e3 * len, 1e-9, 'it totals q L on that edge');
    /* an element face */
    pickSel(t, 'f');
    let fi = -1; for (let i = 0; i < L.quads.length; i++) if (Math.hypot(L.fmid[3 * i] + 0.5, L.fmid[3 * i + 1] + 0.5) < 0.2) { fi = i; break; }
    const sf = scrOf(t, L.quads[fi]); t.tapScreen(sf[0], sf[1]);
    t.click('[data-ms="load"]'); t.click('[data-pkind="load"]'); P = t.cfg().pts;
    ok(P.length === 3 && P[2].t === 'f' && P[2].d === 'n' && t.text('pickSUnit') === 'kPa', 'a pressure of 10 kPa goes on the face, normal to it');
    const q = L.quads[fi], A = Math.abs(M[3 * q[1]] - M[3 * q[0]] + M[3 * q[2]] - M[3 * q[3]]) / 2 * Math.abs(M[3 * q[3] + 1] - M[3 * q[0] + 1] + M[3 * q[2] + 1] - M[3 * q[1] + 1]) / 2;
    T = tot(t); near(T[2], -10e3 * len - 10e3 * A, 1e-9, 'seen from above it pushes down, p times the face area');
    ok(t.doc.querySelector('[data-pd="n"]').classList.contains('on') && !t.hidden('bPFlip'), 'Normal is on, and Other side is offered');
    t.click('#bPFlip'); T = tot(t); near(T[2], -10e3 * len + 10e3 * A, 1e-9, 'Other side pushes it up');
    t.click('[data-pd="0-"]'); T = tot(t); near(T[0], 100e3 - 10e3 * A, 1e-9, 'a face load along −X is p A along −X'); ok(t.hidden('bPFlip'), 'Other side goes with Normal');
    t.click('[data-pd="n"]'); ok(t.cfg().pts[2].d === 'n', 'Normal can be picked again');
    t.frame(); ok(t.texts.indexOf('100 kN') >= 0 && t.texts.indexOf('10 kN/m') >= 0 && t.texts.indexOf('10 kPa') >= 0, 'each placed load is drawn with its size');
    /* a box takes every face fully inside it */
    t.click('[data-ms="select"]'); t.click('.selClr'); t.click('[data-sw="box"]'); ok(t.ui().sw === 'box' && /Drag a box/.test(selTxt(t)), 'Box says to drag');
    const az = t.cam().az; t.drag([2, 2], [t.size()[0] - 2, t.size()[1] - 2]);
    ok(nsel(t) === L.faces.length && t.cam().az === az && /faces added/.test(toast(t)), 'a box round the whole plate selects all ' + L.faces.length + ' faces and does not turn the view (' + toast(t) + ')');
    t.click('.selClr'); t.drag([sf[0] - 4, sf[1] - 4], [sf[0] + 4, sf[1] + 4]); ok(nsel(t) === 0 && /Nothing new/.test(toast(t)), 'a box smaller than a face takes nothing');
    t.drag([2, 2], [t.size()[0] - 2, t.size()[1] - 2]);
    t.click('[data-ms="load"]'); ok(t.doc.getElementById('pickSVal').value === '10' && t.doc.querySelector('[data-pd="n"]').classList.contains('on'), 'Load shows the load already on one of them');
    t.setInput('pickSVal', '5'); P = t.cfg().pts;
    ok(P.filter((p) => p.t === 'f').length === L.faces.length && P.filter((p) => p.t === 'f').every((p) => p.v === 5e3 && p.d === 'n'), 'a value set once goes on every selected face');
    /* wind */
    t.click('[data-pd="w"]'); P = t.cfg().pts.filter((p) => p.t === 'f');
    ok(P.every((p) => p.d === 'w' && p.wd.join() === '1,0,0') && !t.hidden('windP') && !t.hidden('vecP') && t.text('pvLbl') === 'Wind blows along', 'Wind puts the faces under wind along +X, with its box and the speed');
    ok(/look away|takes none|reaches 0 of/.test(t.text('pvComp')), 'wind along the plate reaches none of its faces (' + t.text('pvComp') + ')');
    t.setInput('pv0', '1'); t.setInput('pv1', '0'); t.setInput('pv2', '-1');
    ok(/reaches all/.test(t.text('pvComp')), 'wind down at 45° reaches them all (' + t.text('pvComp') + ')');
    t.setInput('windV', '30'); P = t.cfg().pts.filter((p) => p.t === 'f');
    ok(P.every((p) => Math.abs(p.v - 0.5 * 1.225 * 900) < 1e-9), 'a wind of 30 m/s is ½ · 1.225 · 30² = 551.25 Pa');
    const fz = X(t).conditions(t.ex(), Object.assign({}, t.cfg(), { loads: [], g: 0, pts: P })).total;
    near(-fz[2], 551.25 * 4 / Math.SQRT2, 1e-9, 'on the 2 m plate it pushes down p a² / √2');
    t.frame(); ok(t.texts.some((x) => x === '551 Pa wind, ' + L.faces.length + ' faces'), 'the faces are drawn with their wind, named once (' + t.texts.filter((x) => /wind/.test(x)).join(' | ') + ')');
    t.api().solve(); await solved(t); ok(t.ui().result && t.errors.length === 0, 'it solves with the wind on the faces');
    /* Support: hold the selection */
    t.click('[data-ms="select"]'); t.click('.selClr'); t.click('[data-sf="e"]');
    let edgesB = 0; for (let i = 0; i < L.edges.length; i += 2) { const a = L.edges[i], b = L.edges[i + 1]; if (Math.abs(Math.abs(M[3 * a]) - 1) < 1e-9 && Math.abs(M[3 * a] - M[3 * b]) < 1e-9) edgesB++; }
    const left = t.ex().byName['Left edge'], sl0 = t.api().screen(left.nodes[0]); let sl1 = sl0; left.nodes.forEach((n) => { const s1 = t.api().screen(n); if (Math.hypot(s1[0] - sl0[0], s1[1] - sl0[1]) > Math.hypot(sl1[0] - sl0[0], sl1[1] - sl0[1])) sl1 = s1; });
    t.drag([Math.min(sl0[0], sl1[0]) - 6, Math.min(sl0[1], sl1[1]) - 6], [Math.max(sl0[0], sl1[0]) + 6, Math.max(sl0[1], sl1[1]) + 6]);
    ok(nsel(t) >= edgesB, 'a thin box along the left edge takes its ' + edgesB + ' element edges (' + nsel(t) + ')');
    t.click('[data-ms="support"]'); t.frame();
    ok(t.doc.querySelector('#oSSupport [data-pk="sel"]').classList.contains('on') && sel(t, '#psupBtns button').map((b) => b.textContent).join() === 'Free,Fixed,Pinned,Hold X,Hold Y,Hold Z', 'Support offers Free, Fixed, Pinned and Hold X, Y or Z for the selection');
    t.click('[data-psup="fix"]');
    ok(t.cfg().psup.length === nsel(t) && t.cfg().psup.every((s) => s.k === 'fix' && s.t === 'e') && /^Fixed on \d+ edges\.$/.test(toast(t)), 'Fixed holds each selected edge (' + toast(t) + ')');
    ok(t.doc.querySelector('[data-psup="fix"]').classList.contains('on'), 'and shows as on');
    t.frame(); ok(t.texts.some((x) => /^Fixed, \d+$/.test(x)), 'the held edges are drawn and named once, with how many');
    t.click('[data-psup="z"]'); ok(t.cfg().psup.every((s) => s.k === 'z'), 'Hold Z replaces it');
    t.click('[data-psup="free"]'); ok(t.cfg().psup.length === 0, 'Free takes it off');
    t.click('[data-psup="fix"]');
    t.api().solve(); await solved(t); ok(t.ui().result && t.errors.length === 0, 'it solves with the edge held');
    /* Erase, Undo, saved, and a finer mesh */
    t.click('[data-ms="erase"]'); t.frame(); const sn = t.api().screen(c0);
    t.tapScreen(sn[0], sn[1]); ok(!t.cfg().pts.some((p) => p.t === 'n') && /^Load removed from the node\.Undo$/.test(toast(t)), 'Erase takes the point force off (' + toast(t) + ')');
    t.click('#bSUndo'); ok(t.cfg().pts.some((p) => p.t === 'n'), 'Undo brings it back');
    const nPts = t.cfg().pts.length, nSup = t.cfg().psup.length;
    const saved = JSON.parse(t.win.localStorage.getItem(KEY));
    ok(saved.cfg.plate.pts.length === nPts && saved.cfg.plate.psup.length === nSup, 'the placed loads and supports are saved');
    t.api().level(2); t.frame();
    ok(t.cfg().pts.length === 1 && t.cfg().pts[0].t === 'n' && t.cfg().psup.length === 0 && nsel(t) === 0 && /taken off/.test(toast(t)), 'on a finer mesh the point force stays, edge and face loads and supports go, with a message, and the selection clears (' + toast(t) + ')');
    t.close();
    t = H.open({ storage: { [KEY]: JSON.stringify(Object.assign(saved, { open: true, id: 'plate' })) } }); await t.wait(10);
    ok(t.cfg().pts.length === nPts && t.cfg().psup.length === nSup && t.cfg().pts.some((p) => p.d === 'w'), 'they come back when the app opens again');
    saved.cfg.plate.pts.push({ t: 'n', at: [0, 0, 0], v: 5, d: [0, 0, 0], lv: 1 }, { t: 'x', at: [0, 0, 0], v: 5, d: [0, 0, 1], lv: 1 }, { t: 'n', at: [0.0123, 0, 0], v: 5, d: [0, 0, 1], lv: 1 }, { t: 'f', at: [0, 0, 0], v: -3, d: 'n', lv: 1 }, { t: 'e', at: [0, 0, 0], v: 3, d: 'w', wd: [1, 0, 0], lv: 1 });
    saved.cfg.plate.psup.push({ t: 'n', at: [0, 0, 0], k: 'nail', lv: 1 }, { t: 'n', at: [0.0123, 0, 0], k: 'fix', lv: 1 });
    t.close(); t = H.open({ storage: { [KEY]: JSON.stringify(saved) } }); await t.wait(10);
    ok(t.cfg().pts.length === nPts && t.cfg().psup.length === nSup && t.errors.length === 0, 'saved loads and supports that make no sense are dropped');
    t.close();
    /* a solid: pressure on a face of the bar pushes into it; wind; the named force can take a vector */
    t = H.open({ hash: '#beam' }); await t.wait(10); pickSel(t, 'f');
    const bx = t.ex(), BL = X(t).pickList(bx); let bi = -1;
    for (let i = 0; i < BL.quads.length; i++) if (Math.abs(BL.fmid[3 * i + 2] - 0.2) < 1e-9 && Math.abs(BL.fmid[3 * i] - 1) < 0.15 && Math.abs(BL.fmid[3 * i + 1]) < 0.1) { bi = i; break; }
    const sb = scrOf(t, BL.quads[bi]); t.tapScreen(sb[0], sb[1]);
    t.click('[data-ms="load"]'); t.click('[data-pkind="load"]'); P = t.cfg().pts;
    ok(P.length === 1 && P[0].t === 'f' && Math.abs(P[0].at[2] - 0.2) < 1e-9 && t.text('pickSUnit') === 'MPa' && t.hidden('bPFlip'), 'on the solid the top face takes 1 MPa, with no Other side');
    T = tot(t); ok(T[2] < 0 && Math.abs(T[0]) < 1e-6, 'it pushes down into the bar');
    t.click('[data-pd="w"]'); t.setInput('pv0', '0'); t.setInput('pv1', '0'); t.setInput('pv2', '-1');
    ok(/looks into the wind/.test(t.text('pvComp')) && tot(t)[2] < 0, 'wind blowing down reaches the top face');
    t.setInput('pv2', '1'); ok(/looks away/.test(t.text('pvComp')) && Math.abs(tot(t)[2]) < 1e-9, 'wind blowing up does not');
    t.frame(); ok(t.texts.indexOf('no wind') >= 0, 'and the face is marked with no wind');
    t.click('[data-ms="support"]'); ok(sel(t, '#psupBtns button').map((b) => b.textContent).join() === 'Free,Fixed,Hold X,Hold Y,Hold Z', 'a solid has no Pinned');
    t.click('[data-pk="part"]'); t.click('[data-ms="load"]'); t.click('[data-pk="part"]'); t.tapRegion('Free end'); t.click('[data-ds="vec"]');
    ok(!t.hidden('vecS') && t.doc.querySelector('[data-ds="vec"]').classList.contains('on'), 'the named force has a Vector chip too');
    t.setInput('vs0', '0'); t.setInput('vs1', '1'); t.setInput('vs2', '-1');
    const fl = t.cfg().loads.filter((l) => l.r === 'Free end')[0];
    ok(Math.abs(fl.d[1] - Math.SQRT1_2) < 1e-12 && Math.abs(fl.d[2] + Math.SQRT1_2) < 1e-12 && fl.dv.join() === '0,1,-1', 'its direction is the unit of (0, 1, −1)');
    ok(t.text('vsComp') === '= X 0, Y 70.7, Z -70.7 kN', 'with its parts shown (' + t.text('vsComp') + ')');
    t.click('[data-ds="2-"]'); ok(!t.cfg().loads.filter((l) => l.r === 'Free end')[0].dv && t.hidden('vecS'), 'an axis chip ends the vector');
    t.api().solve(); await solved(t); ok(t.ui().result && t.errors.length === 0, 'the solid solves');
    t.close();
    /* every example: a node, an edge and a face selected and loaded, a face held by a box, and it solves */
    for (const id of IDS) {
      t = openPlates(id); await t.wait(10); t.frame();
      const e = t.ex(), N = e.model.X.length / 3; let n = -1, best = -1;
      const inMesh = new Uint8Array(N); for (const c of e.model.conn) inMesh[c] = 1;
      if (e.model.solids) { for (const l of e.model.lines || []) { inMesh[l.a] = 0; inMesh[l.b] = 0; } for (const c of e.model.solids.conn) inMesh[c] = 0; }   // a tap beside the solid cells and their links may land on them
      if (e.model.solids || id === 'hull') {   // a blade, or the wall of a hull, is a few pixels wide in the whole view: look five times closer at the mesh node nearest the middle, kept where it is
        let c0 = -1, cb = Infinity; for (let i = 0; i < N; i++) { if (!inMesh[i] || !t.api().visible(i)) continue; const s0 = t.api().screen(i), d0 = Math.hypot(s0[0] - 195, s0[1] - 260); if (d0 < cb) { cb = d0; c0 = i; } }
        const p0 = t.api().screen(c0), cm = t.cam(), zf = id === 'hull' ? 2.5 : 5; cm.ox = p0[0] - zf * (p0[0] - cm.ox); cm.oy = p0[1] - zf * (p0[1] - cm.oy); cm.s *= zf; t.frame();
      }
      for (let i = 0; i < N; i++) { if (!inMesh[i] || !t.api().visible(i)) continue; const s1 = t.api().screen(i); const d = -Math.hypot(s1[0] - 195, s1[1] - 260); if (n < 0 || d > best) { best = d; n = i; } }
      const sp = t.api().screen(n);
      let taps = [['n', 0, 0], ['e', 3, 3], ['f', 6, 8]];
      if (e.model.solids || id === 'hull') {   // on a narrow blade or a small element of a hull: the middle of an element side at the node and the middle of that element
        const c4 = e.model.conn;
        for (let q = 0; q < c4.length / 4; q++) {
          const nd = [0, 1, 2, 3].map((k) => c4[4 * q + k]), at = nd.indexOf(n); if (at < 0 || !nd.every((v) => t.api().visible(v))) continue;
          const P = nd.map((v) => t.api().screen(v)), nx = P[(at + 1) % 4];
          taps = [['n', 0, 0], ['e', (nx[0] - sp[0]) / 2, (nx[1] - sp[1]) / 2], ['f', (P[0][0] + P[1][0] + P[2][0] + P[3][0]) / 4 - sp[0], (P[0][1] + P[1][1] + P[2][1] + P[3][1]) / 4 - sp[1]]]; break;
        }
      }
      for (const [f, dx, dy] of taps) { pickSel(t, f); t.tapScreen(sp[0] + dx, sp[1] + dy); t.click('[data-ms="load"]'); t.click('[data-pkind="load"]'); }
      const kinds = t.cfg().pts.slice((e.def.pts || []).length).map((p) => p.t).sort().join('');
      ok(kinds === 'efn', id + ': a node, an edge and a face can each be selected and loaded (' + kinds + ')');
      t.click('[data-ms="load"]'); t.click('[data-pd="w"]'); ok(t.cfg().pts.find((p) => p.t === 'f').d === 'w', id + ': the face can take wind');
      pickSel(t, 'f'); t.click('.selClr'); t.click('[data-sw="box"]'); t.drag([sp[0] - 60, sp[1] - 60], [sp[0] + 60, sp[1] + 60]);
      ok(nsel(t) > 0, id + ': a box selects faces (' + nsel(t) + ')');
      t.click('[data-sw="tap"]'); t.click('[data-ms="support"]'); t.click('[data-psup="fix"]'); ok(t.cfg().psup.length === nsel(t), id + ': the boxed faces can be held');
      t.api().solve(); await solved(t); ok(t.ui().result && t.errors.length === 0, id + ': solves with them: ' + t.errors.join(' | ') + ' ' + toast(t));
      t.close();
    }
  }

  // ---------- Q. Erase many at once: a box, or the selection; Loads, Supports or Both; Undo ----------
  {
    const nsel = (t) => t.ui().sels[t.ui().sf].length;
    const pickSel = (t, f) => { t.click('[data-ms="select"]'); t.click('[data-sf="' + f + '"]'); t.frame(); };
    const snapC = (t) => { const c = t.cfg(); return JSON.stringify([c.sup, c.loads.filter((l) => l.v), c.pts || [], c.psup || [], c.g]); };
    const onC = (t, s) => t.doc.querySelector(s).classList.contains('on');
    for (const id of IDS) {
      let t = openPlates(id, 'rotor'); await t.wait(10); t.frame();
      const e = t.ex(), N = e.model.X.length / 3; let n = -1, best = -1;
      const inMesh = new Uint8Array(N); for (const c of e.model.conn) inMesh[c] = 1;
      if (e.model.solids) { for (const l of e.model.lines || []) { inMesh[l.a] = 0; inMesh[l.b] = 0; } for (const c of e.model.solids.conn) inMesh[c] = 0; }   // a tap beside the solid cells and their links may land on them
      if (e.model.solids || id === 'hull') {   // a blade, or the wall of a hull, is a few pixels wide in the whole view: look five times closer at the mesh node nearest the middle, kept where it is
        let c0 = -1, cb = Infinity; for (let i = 0; i < N; i++) { if (!inMesh[i] || !t.api().visible(i)) continue; const s0 = t.api().screen(i), d0 = Math.hypot(s0[0] - 195, s0[1] - 260); if (d0 < cb) { cb = d0; c0 = i; } }
        const p0 = t.api().screen(c0), cm = t.cam(), zf = id === 'hull' ? 2.5 : 5; cm.ox = p0[0] - zf * (p0[0] - cm.ox); cm.oy = p0[1] - zf * (p0[1] - cm.oy); cm.s *= zf; t.frame();
      }
      for (let i = 0; i < N; i++) { if (!inMesh[i] || !t.api().visible(i)) continue; const s1 = t.api().screen(i); const d = -Math.hypot(s1[0] - 195, s1[1] - 260); if (n < 0 || d > best) { best = d; n = i; } }
      const sp = t.api().screen(n);
      let taps = [['n', 0, 0], ['e', 3, 3], ['f', 6, 8]];
      if (e.model.solids || id === 'hull') {   // on a narrow blade or a small element of a hull: the middle of an element side at the node and the middle of that element
        const c4 = e.model.conn;
        for (let q = 0; q < c4.length / 4; q++) {
          const nd = [0, 1, 2, 3].map((k) => c4[4 * q + k]), at = nd.indexOf(n); if (at < 0 || !nd.every((v) => t.api().visible(v))) continue;
          const P = nd.map((v) => t.api().screen(v)), nx = P[(at + 1) % 4];
          taps = [['n', 0, 0], ['e', (nx[0] - sp[0]) / 2, (nx[1] - sp[1]) / 2], ['f', (P[0][0] + P[1][0] + P[2][0] + P[3][0]) / 4 - sp[0], (P[0][1] + P[1][1] + P[2][1] + P[3][1]) / 4 - sp[1]]]; break;
        }
      }
      for (const [f, dx, dy] of taps) { pickSel(t, f); t.tapScreen(sp[0] + dx, sp[1] + dy); t.click('[data-ms="load"]'); t.click('[data-pkind="load"]'); }
      pickSel(t, 'f'); t.click('.selClr'); t.click('[data-sw="box"]'); t.drag([sp[0] - 50, sp[1] - 50], [sp[0] + 50, sp[1] + 50]);
      t.click('[data-ms="support"]'); t.click('[data-psup="fix"]');
      const nps = t.cfg().psup.length, npl = t.cfg().pts.length, snap0 = snapC(t);
      ok(nps > 0 && npl === 3 + (e.def.pts || []).length, id + ': three picked loads and ' + nps + ' held faces to work on');
      t.click('[data-ms="erase"]');
      ok(onC(t, '[data-sew="tap"]') && onC(t, '[data-srw="both"]') && !t.hidden('bSRmSel') && t.hidden('bSRm'), id + ': Erase opens on Tap and Both, with On the selection');
      // on the selection: the held faces and the loads on selected spots
      t.click('#bSRmSel');
      const want = t.text('bSRm');
      ok(!t.hidden('bSRm') && new RegExp(nps + ' supports?').test(want) && /loads?/.test(want) && snapC(t) === snap0, id + ': the selection marks its loads and supports and removes nothing yet (' + want + ')');
      t.frame(); if (id === 'roof') t.png('out/46-erase-sel-' + id + '.png');
      t.click('#bSRm');
      ok(t.cfg().psup.length === 0 && t.cfg().pts.length < npl && /^Removed/.test(toast(t)), id + ': Remove takes them (' + toast(t) + ')');
      t.click('#bSUndo');
      ok(snapC(t) === snap0, id + ': Undo brings all of it back');
      // a box round the whole picture
      t.click('[data-sew="box"]'); const [W, Hh] = t.size();
      t.drag([2, 2], [W - 2, Hh - 2]);
      const tb = t.text('bSRm');
      const mS = /(\d+) supports?/.exec(tb), mL = /(\d+) loads?/.exec(tb);
      ok(!t.hidden('bSRm') && mS && +mS[1] >= nps && mL && +mL[1] >= npl && snapC(t) === snap0, id + ': the box marks what is in view, the held faces and picked loads among them (' + tb + ')');
      t.frame(); if (id === 'tank' || id === 'beam') t.png('out/47-erase-box-' + id + '.png');
      t.click('[data-srw="sup"]'); ok(/^Remove \d+ supports?$/.test(t.text('bSRm')), id + ': Supports keeps only the supports (' + t.text('bSRm') + ')');
      t.click('[data-srw="load"]'); ok(/^Remove \d+ loads?$/.test(t.text('bSRm')), id + ': Loads keeps only the loads (' + t.text('bSRm') + ')');
      t.click('#bSRm');
      ok(t.cfg().pts.length === 0 && t.cfg().psup.length === nps && JSON.stringify(t.cfg().sup) === JSON.stringify(JSON.parse(snap0)[0]), id + ': Loads removes the loads and leaves every support');
      t.click('#bSUndo'); ok(snapC(t) === snap0, id + ': Undo again');
      t.click('[data-srw="both"]'); t.drag([2, 2], [W - 2, Hh - 2]); t.click('#bSRm');
      ok(t.cfg().pts.length === 0 && t.cfg().psup.length === 0, id + ': Both removes loads and supports');
      t.click('#bSUndo'); ok(snapC(t) === snap0, id + ': and Undo brings them back');
      // a small empty box finds nothing; Cancel clears a mark
      t.drag([2, 2], [40, 40]);
      ok(t.hidden('bSRm') && /There are no loads or supports/.test(toast(t)), id + ': an empty box finds nothing (' + toast(t) + ')');
      t.click('#bSRmNo'); ok(t.hidden('bSRmNo'), id + ': Cancel clears it');
      t.click('[data-sew="tap"]');
      t.api().solve(); await solved(t); ok(t.ui().result && t.errors.length === 0, id + ': solves afterwards: ' + t.errors.join(' | ') + ' ' + toast(t));
      t.close();
    }
  }
  // ---------- the draft of a floater, in its Parameters ----------
  {
    let u = H.open({ hash: '#hull' }); await u.wait(300); u.click('#bSParams');
    ok(!u.hidden('waterS') && u.doc.getElementById('inSDraft').value === '20' && /float at this draft: [\d,]+ t/.test(u.text('waterSLine')), 'the floater\'s Parameters has its draft, 20 m, and the ballast for it: ' + u.text('waterSLine'));
    const b20 = u.text('waterSLine');
    u.setInput('#inSDraft', '30', 'change'); ok(u.cfg().draft === 30 && u.text('waterSLine') !== b20 && !u.doc.getElementById('bSReset').disabled, 'a new draft is taken, with its ballast');
    u.setInput('#inSDraft', '40', 'change'); ok(u.cfg().draft === 30 && u.doc.getElementById('inSDraft').value === '30' && /waterline stays on the columns/.test(toast(u)), 'a draft above the columns is refused');
    u.click('#bSReset'); ok(u.cfg().draft === 20, 'the starting set-up brings 20 m back');
    u.setInput('#inSDraft', '25', 'change'); const saved = u.win.localStorage.getItem(KEY); u.close();
    u = H.open({ storage: { [KEY]: saved } }); await u.wait(300); ok(u.cfg().draft === 25, 'the draft is kept with the example'); u.close();
    u = H.open({ hash: '#plate' }); await u.wait(100); u.click('#bSParams'); ok(u.hidden('waterS') && u.cfg().draft === undefined, 'a plate has no water'); u.close();
  }
  // ---------- the textbook symbols of supports, shared with the other screens ----------
  {
    const spy = (t) => { const Y = t.win.FEMSym, d0 = Y.draw, seen = []; Y.draw = function (c, k, x, y, o) { seen.push({ k, dir: o.dir }); return d0.apply(this, arguments); }; t.win.FEMSketchS.draw(); Y.draw = d0; return seen; };
    let u = H.open({ hash: '#plate' }); await u.wait(300);
    let seen = spy(u);
    ok(seen.length === 12 && seen.every((q) => q.k === 'pin' && q.dir[1] > 0.5), 'the four simply supported edges of the plate each show three pins standing below them: ' + JSON.stringify(seen.map((q) => q.k + ' ' + q.dir.map((v) => v.toFixed(2)))));
    u.close();
    u = H.open({ hash: '#box' }); await u.wait(300); seen = spy(u);
    ok(seen.length >= 1 && seen.every((q) => q.k === 'fixed' && q.dir[0] < 0), 'the built-in end of the box shows a fixed support on its side away from the box: ' + JSON.stringify(seen.map((q) => q.k + ' ' + q.dir.map((v) => v.toFixed(2)))));
    u.close();
    u = H.open({ hash: '#pipe' }); await u.wait(300); seen = spy(u);
    ok(seen.length >= 3 && seen.every((q) => q.k === 'roller'), 'the symmetry faces of the pipe show rollers: ' + JSON.stringify(seen.map((q) => q.k)));
    u.close();
    u = H.open({ hash: '#hull' }); await u.wait(300); seen = spy(u);
    ok(seen.filter((q) => q.k === 'water').length === 4 && seen.filter((q) => q.k === 'spring').length === 3 && seen.length === 7, 'the floater shows its seven springs and no other symbol: ' + JSON.stringify(seen.map((q) => q.k)));
    u.close();
  }
  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('STOPPED', e && e.stack || e); console.log(pass + ' passed, ' + (fail + 1) + ' failed'); process.exit(1); });
