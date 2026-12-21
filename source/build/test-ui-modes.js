// Screen tests for the vibration modes view: the Modes button, stepping through modes, density, sketches with no supports.
const path = require('path');
const { open, wobble } = require('./harness');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) { pass++; } else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
function near(a, b, tol) { return Math.abs(a - b) <= tol; }
const cl = (t, id) => t.doc.getElementById(id).classList;
const beam = (L, EI, rhoA, bl) => bl * bl / (2 * Math.PI * L * L) * Math.sqrt(EI / rhoA);
const EI = 210e9 * 1943e-8, RA = 7850 * 28.5e-4;
(async () => {
  // ---------- A. cantilever example: open the modes view and use every control ----------
  let t = open();
  await t.wait(120);
  ok(t.hidden('oModes') && !cl(t, 'bModes').contains('on'), 'modes row hidden at start');
  ok(t.doc.getElementById('inRho').value === '7850' && t.api().cfg.rho === 7850, 'density defaults to steel', t.doc.getElementById('inRho').value);
  ok(t.doc.getElementById('preset').value === '0', 'default preset still matches with density');
  t.click('#bModes');
  ok(t.ui().mode === 'draw' && t.ui().modes === null && /Draw something first|Nothing|draw/i.test(t.text('toastText')), 'empty sketch: stays in draw with a message', t.text('toastText'));
  t.click('#bMenu'); t.click('[data-ex="cantilever"]');
  ok(/Modes to see it vibrate/.test(t.text('toastText')), 'example toast mentions Modes', t.text('toastText'));
  const before = JSON.stringify(t.S());
  t.click('#bModes');
  ok(t.errors.length === 0, 'no errors', t.errors);
  ok(t.ui().mode === 'modes' && !t.hidden('oModes') && t.hidden('oResult') && t.hidden('oDraw'), 'modes view opens');
  ok(cl(t, 'bModes').contains('on') && t.doc.querySelectorAll('#tools button[data-mode].on').length === 0, 'Modes button lit, no tool lit');
  ok(t.doc.getElementById('toast').hidden, 'no warning for a held structure', t.text('toastText'));
  const R = t.ui().modes;
  ok(R && R.modes.length === 20 && R.nrig === 0 && R.converged && R.dropped === 0, 'twenty modes, none free', R && [R.modes.length, R.nrig, R.converged]);
  ok(near(R.modes[0].f, beam(4, EI, RA, 1.875104), 0.01), 'mode 1 = cantilever closed form', R.modes[0].f);
  ok(t.text('modeLab') === 'Mode 1 of 20' && t.text('modeFreq') === '14.94 Hz', 'label and frequency', t.text('modeLab') + ' | ' + t.text('modeFreq'));
  ok(t.text('modeAmp') === 'size ×1' && t.text('bPlay') === 'Pause', 'size and pause labels', t.text('modeAmp') + ' | ' + t.text('bPlay'));
  // the color bar: from 0 to the largest movement of the shape at unit modal mass. For a cantilever in bending that is 2 / sqrt(mass) = 0.2114
  t.texts.length = 0; await t.wait(150);
  ok(t.texts.includes('0.211 /\u221akg') && t.texts.includes('0') && !t.texts.includes('moves most') && !t.texts.includes('still'), 'color bar runs from 0 to the calculated peak', t.texts.slice(-6).join(' | '));
  ok(JSON.stringify(t.S()) === before, 'sketch untouched by Modes');
  ok(t.ui().result === null, 'no static result held');
  const ph0 = t.ui().phase; await t.wait(400);
  ok(t.ui().phase > ph0 + 0.3, 'it moves by itself', t.ui().phase - ph0);
  t.png('out/m01-moving.png');
  t.click('#bPlay');
  ok(t.ui().play === false && t.text('bPlay') === 'Play', 'pause');
  const ph1 = t.ui().phase; await t.wait(200);
  ok(t.ui().phase === ph1, 'held still while paused');
  t.png('out/m02-mode1.png');
  t.click('#bModeNext');
  ok(t.ui().mi === 1 && t.text('modeLab') === 'Mode 2 of 20' && t.text('modeFreq') === '93.6 Hz *', 'next mode', t.text('modeLab') + ' | ' + t.text('modeFreq'));
  t.png('out/m03-mode2.png');
  t.click('#bModeNext'); t.png('out/m04-mode3.png');
  t.click('#bModeNext'); ok(t.text('modeFreq') === '323.3 Hz', 'mode 4 is the axial one', t.text('modeFreq')); t.png('out/m05-mode4-axial.png');
  t.click('#bModePrev'); t.click('#bModePrev'); t.click('#bModePrev');
  ok(t.ui().mi === 0, 'back to mode 1');
  t.click('#bModePrev');
  ok(t.ui().mi === 19 && t.text('modeLab') === 'Mode 20 of 20', 'previous from the first wraps to the last', t.text('modeLab'));
  t.click('#bModeNext');
  ok(t.ui().mi === 0, 'next from the last wraps to the first');
  t.click('#bAmpUp'); ok(t.ui().mAmp === 2 && t.text('modeAmp') === 'size ×2', 'bigger', t.text('modeAmp'));
  t.png('out/m06-bigger.png');
  t.click('#bAmpDown'); t.click('#bAmpDown'); ok(t.ui().mAmp === 0.5 && t.text('modeAmp') === 'size ×0.5', 'smaller', t.text('modeAmp'));
  for (let i = 0; i < 12; i++) t.click('#bAmpDown'); ok(t.ui().mAmp >= 0.1, 'size has a floor', t.ui().mAmp);
  for (let i = 0; i < 30; i++) t.click('#bAmpUp'); ok(t.ui().mAmp <= 20, 'size has a ceiling', t.ui().mAmp);
  t.click('#bPlay');
  ok(t.ui().play === true && t.text('bPlay') === 'Pause', 'play again');
  const ph2 = t.ui().phase; await t.wait(300); ok(t.ui().phase > ph2, 'moving again');
  // the list of all modes
  t.click('#bModeList');
  ok(!t.hidden('details') && t.text('detTitle') === 'Vibration modes', 'list opens with its title', t.text('detTitle'));
  const rows = t.doc.querySelectorAll('#detBody tr[data-mi]');
  ok(rows.length === 20, 'twenty rows', rows.length);
  ok(/14\.94/.test(rows[0].textContent) && /0\.06695/.test(rows[0].textContent) && /0\.211/.test(rows[0].textContent) && /25 %/.test(rows[0].textContent), 'row 1 has Hz, period, peak and modal mass', rows[0].textContent);
  // the fourth mode of this cantilever is the first one along the member: half of the mass moves with it, and slender-beam theory has no say in it
  ok(/323\.3/.test(rows[3].textContent) && rows[3].children[3].textContent === '0.149' && rows[3].children[4].textContent === '50 %' && !/\*/.test(rows[3].textContent), 'row 4 is the first lengthwise mode: peak sqrt(2 / mass) = 0.1495, 50 %', rows[3].textContent);
  ok(/93\.6 \*(?!\*)/.test(rows[1].textContent) && /849 \*\*/.test(rows[5].textContent) && !/\*/.test(rows[0].textContent), 'modes that slender-beam theory puts too high are starred', rows[1].textContent + ' | ' + rows[5].textContent);
  ok(/unit modal mass/.test(t.text('detBody')) && /more than 3 %/.test(t.text('detBody')) && /more than 20 %/.test(t.text('detBody')), 'the list explains peak, modal mass and the stars');
  ok(rows[0].classList.contains('cur') && !rows[1].classList.contains('cur'), 'current row marked');
  ok(/89\.49 kg/.test(t.text('detBody')) && /7850 kg\/m/.test(t.text('detBody')) && /48 beam elements/.test(t.text('detBody')), 'model line', t.text('detBody'));
  ok(!/0 Hz/.test(t.text('detBody')), 'no free-body note for a held structure');
  t.click(rows[2].querySelector('td'));
  ok(t.hidden('details') && t.ui().mi === 2 && t.text('modeLab') === 'Mode 3 of 20' && t.text('modeFreq') === '262.1 Hz *', 'tap a row to pick it', t.text('modeLab') + ' ' + t.text('modeFreq'));
  t.click('#bModeList');
  ok(t.doc.querySelectorAll('#detBody tr.cur').length === 1 && t.doc.querySelector('#detBody tr.cur').getAttribute('data-mi') === '2', 'list follows the choice');
  t.click('#details [data-close]');
  // touching the picture
  t.tapWorld([2, 0]);
  ok(t.ui().mode === 'modes' && t.errors.length === 0, 'a tap changes nothing');
  const ox = t.view().ox; t.drag([200, 300], [140, 260]);
  ok(t.ui().mode === 'modes' && t.view().ox !== ox, 'a drag moves the view');
  const s0 = t.view().s; t.pinch([150, 280], [250, 280], [100, 280], [300, 280]);
  ok(t.view().s > s0 && t.ui().mode === 'modes', 'a pinch zooms');
  t.click('#bFit');
  ok(t.ui().mode === 'modes', 'fit keeps the view open');
  // density and material while the modes are open
  { const vis = (q) => { const e = t.doc.querySelector(q); return !!e && !e.closest('[hidden]'); }; ok(vis('#oModes [data-par]') && !vis('#bParams'), 'Parameters sits in the Modes row while the modes are open'); }
  t.click('#oModes [data-par]'); ok(!t.hidden('params2'), 'and opens from there');
  t.setInput('inRho', 31400, 'change');
  ok(t.ui().mode === 'modes' && t.ui().mi === 2 && near(t.ui().modes.modes[0].f, R.modes[0].f / 2, 1e-6), 'four times the density halves the frequencies, same mode kept', t.ui().modes.modes[0].f);
  ok(t.doc.getElementById('preset').value === '-1', 'preset shows custom after a density change', t.doc.getElementById('preset').value);
  ok(JSON.parse(t.win.localStorage.getItem('femmobile.v1')).cfg.rho === 31400, 'density saved');
  t.setInput('inRho', 0, 'change');
  ok(t.api().cfg.rho === 31400 && t.doc.getElementById('inRho').value === '31400', 'zero density refused', t.doc.getElementById('inRho').value);
  t.setInput('inRho', '', 'change');
  ok(t.api().cfg.rho === 31400, 'empty density refused');
  t.doc.getElementById('preset').value = '2'; t.doc.getElementById('preset').dispatchEvent(new t.win.Event('change', { bubbles: true }));
  ok(t.api().cfg.rho === 2700 && t.api().cfg.E === 70 && t.doc.getElementById('inRho').value === '2700', 'aluminium preset sets its density');
  ok(t.ui().mode === 'modes' && near(t.ui().modes.modes[0].f, beam(4, 70e9 * 20.8e-8, 2700 * 5.64e-4, 1.875104), 0.005), 'modes recomputed for the preset', t.ui().modes.modes[0].f);
  t.doc.getElementById('preset').value = '0'; t.doc.getElementById('preset').dispatchEvent(new t.win.Event('change', { bubbles: true }));
  ok(t.api().cfg.rho === 7850 && t.text('modeFreq') === '262.1 Hz *', 'back to steel', t.text('modeFreq'));
  t.click('#params2 [data-close]');
  // moving between Solve and Modes
  t.click('#bSolve');
  ok(t.ui().mode === 'result' && t.ui().modes === null && t.hidden('oModes') && !t.hidden('oResult') && !cl(t, 'bModes').contains('on'), 'Solve from the modes view', t.text('toastText'));
  t.click('#bDetails'); ok(t.text('detTitle') === 'Results' && /Clamp/.test(t.text('detBody')), 'static details keep their title'); t.click('#details [data-close]');
  t.click('#bModes');
  ok(t.ui().mode === 'modes' && t.ui().result === null && t.ui().mi === 0 && t.ui().play === true, 'Modes from the result view starts fresh');
  t.click('#tools button[data-mode="load"]');
  ok(t.ui().mode === 'load' && t.ui().modes === null && t.hidden('oModes'), 'a tool leaves the modes view');
  t.click('#bModes');
  t.click('#bUndo');
  ok(t.ui().mode !== 'modes' && t.ui().modes === null, 'undo leaves the modes view', t.ui().mode);
  t.click('#bRedo');
  ok(t.S().prims.length === 1, 'redo brings the example back');
  ok(t.errors.length === 0, 'no errors in A', t.errors);
  t.close();

  // ---------- B. no supports, one pin, loads ignored ----------
  t = open();
  await t.wait(120);
  t.strokeWorld(wobble([[0.03, 0.02], [3.98, -0.03]], 0.05, 30)); t.clickText('#fitBtns', 'Straighten');
  t.click('#bSolve');
  ok(t.ui().mode !== 'result', 'Solve still refuses a sketch with no supports', t.text('toastText'));
  t.click('#bModes');
  ok(t.ui().mode === 'modes' && t.ui().modes.nrig === 3, 'Modes works with no supports', t.text('toastText'));
  ok(/No supports/.test(t.text('toastText')) && /3 free-body motions/.test(t.text('toastText')) && !t.doc.getElementById('toast').hidden, 'says what was left out', t.text('toastText'));
  ok(near(t.ui().modes.modes[0].f, beam(4, EI, RA, 4.730041), 0.02) && t.text('modeFreq') === '95.04 Hz *', 'free beam closed form', t.text('modeFreq'));
  t.click('#bModeList'); ok(/3 free-body motions at 0 Hz are left out/.test(t.text('detBody')), 'list repeats the note', t.text('detBody')); t.click('#details [data-close]');
  t.click('#bPlay'); t.png('out/m07-free-beam.png');
  t.click('#tools button[data-mode="support"]'); t.click('[data-sup="pin"]'); t.tapWorld([0, 0]);
  t.click('#bModes');
  ok(t.ui().modes.nrig === 1 && /Not fully held: 1 free-body motion at 0 Hz is left out/.test(t.text('toastText')), 'one pin: it can still spin', t.text('toastText'));
  ok(near(t.ui().modes.modes[0].f, beam(4, EI, RA, 3.926602), 0.02), 'pinned-free closed form', t.ui().modes.modes[0].f);
  t.click('#tools button[data-mode="support"]'); t.click('[data-sup="rollerY"]'); t.tapWorld([4, 0]);
  t.click('#tools button[data-mode="load"]'); t.tapWorld([2, 0]);
  ok(t.S().ploads.length === 1, 'a load is on');
  t.click('#bModes');
  const f1 = t.ui().modes.modes[0].f;
  ok(t.ui().modes.nrig === 0 && near(f1, beam(4, EI, RA, Math.PI), 0.02) && t.doc.getElementById('toast').hidden, 'simply supported closed form, no note', f1 + ' ' + t.text('toastText'));
  t.click('#bPlay'); t.png('out/m08-simply-supported.png');
  t.click('#bSolve'); ok(t.ui().mode === 'result', 'Solve works on the same sketch');
  ok(t.errors.length === 0, 'no errors in B', t.errors);
  t.close();

  // ---------- C. the other examples, the saved-copy build, dark colours, a small screen ----------
  for (const [ex, file, o] of [['portal', 'dist/index.html', {}], ['ring', 'dist/index.html', {}], ['portal', 'dist/pwa/index.html', { dark: true }], ['ring', 'dist/pwa/index.html', { w: 320, h: 380 }]]) {
    t = open(Object.assign({ file: path.join(__dirname, file) }, o));
    await t.wait(120);
    t.click('#bMenu'); t.click('[data-ex="' + ex + '"]'); t.click('#bModes');
    const M = t.ui().modes, tag = ex + ' ' + file + ' ' + JSON.stringify(o);
    ok(t.ui().mode === 'modes' && M && M.modes.length === 20 && M.converged && M.nrig === 0, 'modes: ' + tag, t.text('toastText'));
    const D = t.api().FEM.modes({ prims: t.S().prims, supports: t.S().supports, E: 210e9, A: 28.5e-4, I: 1943e-8, rho: 7850 }, 6);
    ok(M && near(M.modes[0].f, D.modes[0].f, 1e-7 * D.modes[0].f) && M.modes.every((m, i) => !i || m.f >= M.modes[i - 1].f), 'same as a direct solve, in rising order: ' + tag);
    for (let k = 0; k < 3; k++) { t.click('#bPlay'); t.png('out/m1' + ['p', 'r'][+(ex === 'ring')] + (o.dark ? 'd' : o.w ? 's' : '') + '-mode' + (k + 1) + '.png'); t.click('#bPlay'); t.click('#bModeNext'); }
    await t.wait(150);
    ok(t.errors.length === 0, 'no errors: ' + tag, t.errors);
    t.close();
  }

  // ---------- D. settings saved before density existed ----------
  const S0 = { prims: [], supports: [], ploads: [], dloads: [], nextId: 1 };
  t = open({ storage: { 'femmobile.v1': JSON.stringify({ S: S0, cfg: { E: 70, A: 5.64, I: 20.8, grid: 0.5 } }) } });
  await t.wait(120);
  ok(t.api().cfg.rho === 2700 && t.doc.getElementById('preset').value === '2', 'old aluminium settings get aluminium density', t.api().cfg.rho);
  t.close();
  t = open({ storage: { 'femmobile.v1': JSON.stringify({ S: S0, cfg: { E: 123, A: 4, I: 5, grid: 0.5 } }) } });
  await t.wait(120);
  ok(t.api().cfg.rho === 7850 && t.doc.getElementById('preset').value === '-1', 'old custom settings get steel density', t.api().cfg.rho);
  t.close();
  t = open({ storage: { 'femmobile.v1': JSON.stringify({ S: S0, cfg: { E: 123, A: 4, I: 5, rho: 1000, grid: 0.5 } }) } });
  await t.wait(120);
  ok(t.api().cfg.rho === 1000, 'saved density comes back', t.api().cfg.rho);
  t.close();

  // a custom section saved without a density: steel is assumed, and the first use of Modes says so, once
  const S1 = { prims: [{ id: 1, kind: 'line', pts: [[0, 0], [4, 0]], closed: false }], supports: [{ id: 2, x: 0, y: 0, type: 'clamp' }], ploads: [], dloads: [], nextId: 3 };
  t = open({ storage: { 'femmobile.v1': JSON.stringify({ S: S1, cfg: { E: 123, A: 4, I: 5, grid: 0.5 } }) } });
  await t.wait(120);
  ok(t.api().cfg.rhoSet === false, 'density is known to be assumed');
  t.click('#bModes');
  ok(t.ui().mode === 'modes' && /No density was saved with this section, so 7850 kg\/m/.test(t.text('toastText')), 'first Modes says which density is used', t.text('toastText'));
  ok(t.api().cfg.rhoSet === true && JSON.parse(t.win.localStorage.getItem('femmobile.v1')).cfg.rhoSet === true, 'and remembers that it said so');
  t.click('#tools button[data-mode="draw"]'); t.click('#bModes');
  ok(t.doc.getElementById('toast').hidden || !/No density/.test(t.text('toastText')), 'said once only', t.text('toastText'));
  t.close();
  t = open({ storage: { 'femmobile.v1': JSON.stringify({ S: S1, cfg: { E: 123, A: 4, I: 5, grid: 0.5 } }) } });
  await t.wait(120);
  t.setInput('inRho', '500', 'change'); t.click('#bModes');
  ok(t.api().cfg.rhoSet === true && t.doc.getElementById('toast').hidden, 'no note once a density was typed in', t.text('toastText'));
  t.close();

  // ---------- E. what the review asked for ----------
  // a result that rounding leaves rough keeps its mark for as long as it is on screen
  t = open();
  await t.wait(120);
  t.strokeWorld(wobble([[0.02, 0.03], [3.97, 3.02]], 0.04, 30)); t.clickText('#fitBtns', 'Straighten');
  t.click('#tools button[data-mode="support"]'); t.click('[data-sup="clamp"]'); t.tapWorld([0, 0]);
  ok(t.S().prims.length === 1 && t.S().supports.length === 1, 'a clamped beam at an angle', JSON.stringify(t.S().prims.map((p) => p.pts)));
  t.setInput('inI', '1.943e-5', 'change');
  t.click('#bModes');
  let R2 = t.ui().modes;
  ok(t.ui().mode === 'modes' && R2 && !R2.converged && R2.modes[0].rough === true, 'very thin section: solved, but known to be rough', R2 && R2.change);
  ok(/marked ≈ are rough/.test(t.text('toastText')) && t.doc.getElementById('toast').className === 'warn', 'the note says so', t.text('toastText'));
  ok(/^≈ /.test(t.text('modeFreq')), 'the frequency carries the mark', t.text('modeFreq'));
  t.rawEv('pointerdown', 1, 5, 5); t.rawEv('pointerup', 1, 5, 5); await t.wait(30);
  ok(/^≈ /.test(t.text('modeFreq')), 'and keeps it after the note is gone', t.text('modeFreq'));
  t.click('#bModeList');
  ok(t.doc.querySelector('#detBody p.warn') && /marked ≈ are rough/.test(t.text('detBody')) && /≈ /.test(t.doc.querySelector('#detBody tr.pick td:nth-child(2)').textContent), 'the list says it too', t.text('detBody').slice(0, 200));
  t.click('#details [data-close]'); t.click('#bPlay'); t.png('out/m20-rough.png');
  const figs = t.text('modeFreq').replace(/[^0-9.]/g, '').replace(/^0\.0*/, '').replace('.', '').length;
  ok(figs <= 3, 'a rough value shows fewer figures', t.text('modeFreq'));
  // a section so thin that nothing can be trusted: no numbers, and the old ones leave the screen
  t.setInput('inI', '1e-300', 'change');
  ok(t.ui().mode !== 'modes' && t.ui().modes === null && t.hidden('oModes') && /cannot be trusted/.test(t.text('toastText')), 'a refused re-run leaves the modes view', t.ui().mode + ' | ' + t.text('toastText'));
  t.setInput('inI', '1943', 'change'); t.click('#bModes');
  ok(t.ui().mode === 'modes' && t.ui().modes.converged && !/≈/.test(t.text('modeFreq')), 'back to a normal section: no mark', t.text('modeFreq'));
  ok(t.errors.length === 0, 'no errors in E1', t.errors);
  t.close();

  // density plays no part in the static result, so changing it must not run Solve again
  t = open();
  await t.wait(120);
  t.click('#bMenu'); t.click('[data-ex="cantilever"]'); t.click('#bSolve');
  const res0 = t.ui().result;
  t.setInput('inRho', '2000', 'change');
  ok(t.ui().mode === 'result' && t.ui().result === res0 && t.api().cfg.rho === 2000, 'density change leaves the static result alone');
  t.setInput('inE', '70', 'change');
  ok(t.ui().mode === 'result' && t.ui().result !== res0, 'a stiffness change still re-runs Solve');
  t.setInput('inE', '1e300', 'change');
  ok(t.ui().mode !== 'result' && t.ui().result === null && /cannot be trusted/.test(t.text('toastText')), 'a refused static re-run leaves the result view', t.ui().mode + ' | ' + t.text('toastText'));
  t.setInput('inE', '210', 'change');
  // the animation rests while a sheet covers it, and picks up again
  t.click('#bModes'); await t.wait(120);
  const p0 = t.ui().phase; await t.wait(150); const p1 = t.ui().phase;
  ok(p1 > p0, 'the mode is moving', p0 + ' ' + p1);
  t.click('#bMenu'); await t.wait(80); const p2 = t.ui().phase; await t.wait(200); const p3 = t.ui().phase;
  ok(p3 === p2, 'it rests under the menu', p2 + ' ' + p3);
  t.click('#menu [data-close]'); await t.wait(200);
  ok(t.ui().phase > p3, 'and moves again when the menu closes', t.ui().phase);
  t.click('#bModeList'); await t.wait(80); const p4 = t.ui().phase; await t.wait(150);
  ok(t.ui().phase === p4, 'it rests under the list of modes');
  t.click(t.doc.querySelector('#detBody tr.pick[data-mi="2"]')); await t.wait(150);
  ok(t.ui().mi === 2 && t.hidden('details') && t.ui().phase > p4, 'picking a row shows that mode, moving');
  // a density change in the modes view keeps the mode on screen and says nothing twice
  t.setInput('inRho', '7850', 'change');
  ok(t.ui().mode === 'modes' && t.ui().mi === 2 && t.text('modeFreq') === '262.1 Hz *', 'density change re-runs the modes, same mode shown', t.text('modeFreq'));
  ok(t.errors.length === 0, 'no errors in E2', t.errors);
  t.close();

  // the stars use the shear stiffness that goes with the chosen section: timber is far softer in shear than steel, so more of its modes are starred
  t = open(); await t.wait(120);
  t.click('#bMenu'); t.click('[data-ex="cantilever"]'); t.click('#bModes');
  const starRows = () => [...t.doc.querySelectorAll('#detBody tr[data-mi]')].map((tr) => (/\*\*/.test(tr.children[1].textContent) ? 2 : /\*/.test(tr.children[1].textContent) ? 1 : 0));
  const want = (k) => t.ui().modes.modes.map((m) => { const e = Math.sqrt(1 + (1 + k) * m.rot) - 1; return e > 0.2 ? 2 : e > 0.03 ? 1 : 0; });
  t.click('#bModeList');
  ok(JSON.stringify(starRows()) === JSON.stringify(want(5)) && /assumes a steel I-section or tube/.test(t.text('detBody')), 'steel preset: stars from the steel shear ratio', starRows().join(''));
  t.click('#details [data-close]'); t.click('#bParams'); t.setInput('preset', '3', 'change'); t.click('#params2 [data-close]');
  t.click('#bModeList');
  const tim = starRows();
  ok(t.api().cfg.E === 11 && JSON.stringify(tim) === JSON.stringify(want(19)) && JSON.stringify(tim) !== JSON.stringify(want(5)) && /typical of the chosen section/.test(t.text('detBody')), 'timber preset: stars from the timber shear ratio, and the text says so', tim.join('') + ' against ' + want(5).join('') + ' with the steel ratio');
  ok(/Starred modes may also come in a different order/.test(t.text('detBody')), 'the list warns that starred modes may change order');
  t.click('#details [data-close]'); t.click('#bParams'); t.setInput('inI', '6000', 'change'); t.click('#params2 [data-close]'); t.click('#bModeList');
  ok(JSON.stringify(starRows()) === JSON.stringify(want(5)) && /assumes a steel I-section or tube/.test(t.text('detBody')), 'own values: back to the general assumption, and the text says which', starRows().join(''));
  ok(t.errors.length === 0, 'no errors with other sections', t.errors);
  t.close();

  // many members that are nearly alike: the note names that cause, not rounding
  const S3 = { prims: [], supports: [], ploads: [], dloads: [], nextId: 46 };
  for (let i = 0; i < 45; i++) S3.prims.push({ id: i + 1, kind: 'line', pts: [[i * 0.5, 0], [i * 0.5, 3 + i * 0.001]], closed: false });
  t = open({ storage: { 'femmobile.v1': JSON.stringify({ S: S3, cfg: { E: 210, A: 28.5, I: 1943, rho: 7850, grid: 0.5 } }) } });
  await t.wait(120);
  t.click('#bModes');
  ok(t.ui().mode === 'modes' && t.ui().modes.cut === true && /nearly alike, so the frequencies marked \u2248 are rough/.test(t.text('toastText')) && /^\u2248 /.test(t.text('modeFreq')), 'nearly equal members: marked, with the right reason', t.text('toastText') + ' | ' + t.text('modeFreq'));
  ok(t.ui().modes.modes.length === 6 && t.ui().modes.dropped === 14 && /Only the first 6 of 20 modes settled for this sketch, so those are shown\./.test(t.text('toastText')) && !/large, so the first/.test(t.text('toastText')), 'and fewer modes than usual are shown, with a note that does not call the sketch large', t.text('toastText'));
  t.click('#bModeList'); ok(/nearly alike/.test(t.text('detBody')) && !/Rounding limits/.test(t.text('detBody')) && /Only the first 6 of 20 modes settled/.test(t.text('detBody')), 'and the list gives the same reason'); t.click('#details [data-close]');
  t.close();

  // two notes at once: a support that is not on the structure, and no supports that hold
  const S2 = { prims: [{ id: 1, kind: 'line', pts: [[0, 0], [4, 0]], closed: false }], supports: [{ id: 2, x: 9, y: 9, type: 'pin' }, { id: 3, x: 8, y: 9, type: 'pin' }], ploads: [], dloads: [], nextId: 4 };
  t = open({ storage: { 'femmobile.v1': JSON.stringify({ S: S2, cfg: { E: 210, A: 28.5, I: 1943, rho: 7850, grid: 0.5 } }) } });
  await t.wait(120);
  t.click('#bModes');
  if (t.ui().modes) {
    ok(/2 supports are not on the structure and were left out\./.test(t.text('toastText')) && /3 free-body motions at 0 Hz are left out/.test(t.text('toastText')), 'both notes show, with the right grammar', t.text('toastText'));
  } else ok(t.S().supports.length === 0, 'stray supports are cleaned away on load', t.text('toastText'));
  t.close();

  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
