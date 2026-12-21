const { open, wobble, roughCircle } = require('./harness');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) { pass++; } else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
function near(a, b, tol) { return Math.abs(a - b) <= tol; }
(async () => {
  // ---------- A. requirement 2, 3, 4, 5: cantilever drawn by hand ----------
  let t = open();
  await t.wait(120);
  ok(t.errors.length === 0, 'no load errors', t.errors);
  ok(t.ui().mode === 'draw' && !t.hidden('oDraw') && t.hidden('oSupport'), 'starts in draw mode');
  ok(t.doc.getElementById('bUndo').disabled, 'undo disabled at start');
  t.strokeWorld(wobble([[0.07, -0.05], [3.93, 0.06]], 0.08, 30));
  ok(!t.hidden('fit'), 'prompt shows after a wobbly line');
  ok(/straight line \(4 m\)\. Straighten it\?/.test(t.text('fitText')), 'prompt asks to straighten', t.text('fitText'));
  ok(t.buttons('#fitBtns').join('|') === 'Straighten|Keep as drawn|Discard', 'line prompt buttons', t.buttons('#fitBtns'));
  ok(t.S().prims.length === 0, 'nothing added before the answer');
  t.clickText('#fitBtns', 'Straighten');
  ok(t.hidden('fit'), 'prompt closes');
  let P = t.S().prims;
  ok(P.length === 1 && P[0].kind === 'line' && JSON.stringify(P[0].pts) === '[[0,0],[4,0]]', 'line snapped to (0,0)-(4,0)', JSON.stringify(P));
  ok(!t.doc.getElementById('bUndo').disabled, 'undo enabled');
  ok(/Straight line, 4 m/.test(t.text('toastText')), 'toast names the line', t.text('toastText'));
  t.png('out/02-line.png');
  // support
  t.click('#tools button[data-mode="support"]');
  ok(t.ui().mode === 'support' && !t.hidden('oSupport') && t.hidden('oDraw'), 'support mode');
  t.click('[data-sup="clamp"]');
  t.tapWorld([0, 0], [6, -9]);                       // a sloppy tap near the left end
  ok(t.S().supports.length === 1 && t.S().supports[0].type === 'clamp' && t.S().supports[0].x === 0 && t.S().supports[0].y === 0, 'clamp at the left end', JSON.stringify(t.S().supports));
  t.tapWorld([2, 2]);                                 // tap in empty space
  ok(t.S().supports.length === 1 && /Tap a point on the structure/.test(t.text('toastText')), 'tap off the structure adds nothing');
  // load
  t.click('#tools button[data-mode="load"]');
  ok(t.text('loadUnit') === 'kN' && t.doc.getElementById('loadVal').value === '10', 'load defaults', t.text('loadUnit') + ' ' + t.doc.getElementById('loadVal').value);
  ok(t.doc.querySelector('[data-dir="normal"]').hidden && !t.doc.querySelector('[data-dir="cw"]').hidden, 'point load shows moment buttons only');
  t.tapWorld([4, 0], [-7, 8]);
  ok(t.S().ploads.length === 1 && t.S().ploads[0].fy === -10 && t.S().ploads[0].x === 4, 'point load 10 kN down at the tip', JSON.stringify(t.S().ploads));
  t.png('out/03-loaded.png');
  // solve
  t.click('#bSolve');
  ok(t.ui().mode === 'result' && !t.hidden('oResult'), 'result mode after solve', t.text('toastText'));
  const exact = 10e3 * 64 / (3 * 210e9 * 1943e-8) * 1e3;   // mm
  ok(near(t.ui().result.maxDisp * 1e3, exact, 0.01), 'tip deflection = PL^3/3EI', t.ui().result.maxDisp * 1e3 + ' vs ' + exact);
  ok(/52\.3 mm/.test(t.text('resMax')), 'max shown', t.text('resMax'));
  ok(/×/.test(t.text('resScale')), 'scale shown', t.text('resScale'));
  await t.wait(900);
  t.png('out/04-result.png');
  ok(t.ui().anim === 1, 'animation finished');
  t.click('#bDetails');
  ok(!t.hidden('details') && /Clamp \(0, 0\)/.test(t.text('detBody')) && /40/.test(t.text('detBody')), 'details list reactions', t.text('detBody'));
  t.click('#details [data-close]');
  ok(t.hidden('details') && t.hidden('backdrop'), 'details close');
  const s0 = t.ui().scale; t.click('#bScaleUp'); ok(t.ui().scale > s0, 'scale up'); t.click('#bScaleDown'); ok(t.ui().scale === s0, 'scale down', t.ui().scale + ' ' + s0);
  t.tapWorld([4, 0]);
  ok(t.ui().readout && near(t.ui().readout[4] * 1e3, exact, 0.01), 'tap in results reads a point');
  t.png('out/05-readout.png');
  // leaving results by choosing a tool
  t.click('#tools button[data-mode="draw"]');
  ok(t.ui().mode === 'draw' && t.ui().result === null, 'back to draw');
  const saved = t.win.localStorage.getItem('femmobile.v1');
  ok(!!saved && JSON.parse(saved).S.prims.length === 1, 'sketch saved on the device');
  t.close();

  // ---------- B. it comes back after closing ----------
  t = open({ storage: { 'femmobile.v1': saved } });
  await t.wait(120);
  ok(t.S().prims.length === 1 && t.S().supports.length === 1 && t.S().ploads.length === 1, 'sketch restored after reopening');
  ok(t.errors.length === 0, 'no errors on restore', t.errors);
  t.click('#bSolve'); ok(t.ui().mode === 'result', 'restored sketch solves');
  t.close();
  t = open({ storage: { 'femmobile.v1': '{bad json' } });
  await t.wait(120);
  ok(t.errors.length === 0 && t.S().prims.length === 0, 'broken saved data is ignored', t.errors);
  t.close();

  // ---------- C. circles, arcs, shapes, free strokes ----------
  t = open();
  await t.wait(120);
  t.strokeWorld(roughCircle([0.1, 1.05], 1.45, 0.06));
  ok(/Looks like a circle \(radius 1\.5 m\)\. Fit it to a true circle\?/.test(t.text('fitText')), 'circle prompt', t.text('fitText'));
  ok(t.buttons('#fitBtns').join('|') === 'Fit circle|Keep as drawn|Discard', 'circle prompt buttons', t.buttons('#fitBtns'));
  t.png('out/06-circle-prompt.png');
  t.clickText('#fitBtns', 'Fit circle');
  P = t.S().prims;
  ok(P.length === 1 && P[0].kind === 'circle' && P[0].r === 1.5 && P[0].c[0] === 0 && P[0].c[1] === 1 && P[0].pts.length === 64 && P[0].closed, 'circle fitted: centre (0,1), r 1.5', JSON.stringify([P[0].c, P[0].r, P[0].pts.length]));
  // support at bottom of the circle, load on top
  t.click('#tools button[data-mode="support"]'); t.click('[data-sup="pin"]'); t.tapWorld([0, -0.5], [4, 5]);
  ok(t.S().supports.length === 1 && near(t.S().supports[0].x, 0, 1e-9) && near(t.S().supports[0].y, -0.5, 1e-9), 'pin at circle bottom', JSON.stringify(t.S().supports));
  t.click('[data-sup="rollerY"]'); t.tapWorld([1.5, 1], [3, 3]);
  ok(t.S().supports.length === 2 && t.S().supports[1].type === 'rollerY', 'roller on the circle side');
  t.click('#tools button[data-mode="load"]'); t.click('[data-kind="surface"]');
  ok(t.text('loadUnit') === 'kN/m' && !t.doc.querySelector('[data-dir="normal"]').hidden && t.doc.querySelector('[data-dir="cw"]').hidden, 'surface load options');
  t.click('[data-dir="normal"]'); t.setInput('loadVal', 8);
  t.tapWorld([-1.5, 1], [2, 0]);
  ok(t.S().dloads.length === 1 && t.S().dloads[0].w === 8 && t.S().dloads[0].dir === 'normal', 'pressure on the ring', JSON.stringify(t.S().dloads));
  t.png('out/07-ring-pressure.png');
  t.tapWorld([-1.5, 1], [2, 0]);
  ok(t.S().dloads.length === 1 && t.S().dloads[0].w === -8, 'second tap flips the pressure');
  t.click('#bUndo'); ok(t.S().dloads[0].w === 8, 'undo restores outward pressure');
  t.click('#bSolve');
  ok(t.ui().mode === 'result', 'ring solves', t.text('toastText'));
  await t.wait(900); t.png('out/08-ring-result.png');
  // undo from the result screen leaves results
  t.click('#bUndo'); ok(t.ui().mode !== 'result' && t.S().dloads.length === 0, 'undo in results goes back to editing');
  t.click('#bRedo'); ok(t.S().dloads.length === 1, 'redo');
  // erase
  t.click('#tools button[data-mode="erase"]');
  t.tapWorld([-1.5, 1]); ok(t.S().dloads.length === 0 && t.S().prims.length === 1, 'erase removes the surface load first');
  t.tapWorld([1.5, 1]); ok(t.S().supports.length === 1, 'erase removes the roller');
  t.tapWorld([-1.5, 1]); ok(t.S().prims.length === 0 && t.S().supports.length === 0, 'erase removes the circle and its orphan support', JSON.stringify(t.S()));
  t.click('#bUndo'); ok(t.S().prims.length === 1 && t.S().supports.length === 1, 'undo brings them back');
  t.close();

  // rectangle in one stroke, arc, free stroke, keep as drawn, discard, straight-line alternative
  t = open();
  await t.wait(120);
  t.strokeWorld(wobble([[-2, 0], [-2, 2.05], [1.05, 2], [1, 0.02], [-1.95, 0.03]], 0.05, 16));
  ok(/straight sides/.test(t.text('fitText')), 'rectangle prompt', t.text('fitText'));
  t.png('out/09-rect-prompt.png');
  t.clickText('#fitBtns', 'Straighten');
  P = t.S().prims;
  ok(P.length === 4 && P.every((p) => p.kind === 'line'), 'rectangle became 4 lines', JSON.stringify(P.map((p) => p.pts)));
  const corners = {}; P.forEach((p) => p.pts.forEach((q) => { corners[q.join(',')] = 1; }));
  ok(Object.keys(corners).sort().join(' ') === '-2,0 -2,2 1,0 1,2', 'rectangle corners on the grid and closed', Object.keys(corners).sort().join(' '));
  // diagonal brace: ends snap to the corners
  t.strokeWorld(wobble([[-1.9, 0.1], [0.92, 1.93]], 0.05, 24));
  ok(/straight line/.test(t.text('fitText')), 'brace prompt');
  // starting another stroke accepts the pending guess
  t.strokeWorld(wobble([[1, 2], [3, 2]], 0.04, 20));
  P = t.S().prims;
  ok(P.length === 5 && JSON.stringify(P[4].pts) === '[[-2,0],[1,2]]', 'pending line accepted by the next stroke, snapped to corners', JSON.stringify(P[4] && P[4].pts));
  t.clickText('#fitBtns', 'Discard');
  ok(t.S().prims.length === 5 && t.hidden('fit'), 'discard drops the stroke');
  // arc
  const arcPts = []; for (let i = 0; i <= 30; i++) { const a = Math.PI * i / 30; arcPts.push([2 - Math.cos(a) * 1.02 + 0.02 * Math.sin(7 * a), 2 + Math.sin(a) * 0.98]); }
  t.strokeWorld(arcPts);
  ok(/arc/.test(t.text('fitText')), 'arc prompt', t.text('fitText'));
  ok(t.buttons('#fitBtns').join('|') === 'Fit arc|Keep as drawn|Straight line|Circle|Discard', 'arc buttons', t.buttons('#fitBtns'));
  t.clickText('#fitBtns', 'Fit arc');
  P = t.S().prims;
  ok(P.length === 6 && P[5].kind === 'arc' && near(P[5].pts[0][0], 1, 1e-9) && near(P[5].pts[0][1], 2, 1e-9) && near(P[5].pts[P[5].pts.length - 1][0], 3, 1e-9), 'arc from (1,2) to (3,2)', JSON.stringify([P[5].pts[0], P[5].pts[P[5].pts.length - 1], P[5].r]));
  // free stroke
  const sPts = []; for (let i = 0; i <= 40; i++) { const u = i / 40; sPts.push([-4 + 1.2 * Math.sin(u * 2 * Math.PI), -0.5 + 3 * u]); }
  t.strokeWorld(sPts);
  ok(/Not clearly a line or a circle/.test(t.text('fitText')), 'free prompt', t.text('fitText'));
  ok(t.buttons('#fitBtns')[0] === 'Keep as drawn' && t.buttons('#fitBtns').indexOf('Straight line') > 0, 'free buttons', t.buttons('#fitBtns'));
  t.clickText('#fitBtns', 'Keep as drawn');
  ok(t.S().prims.length === 7 && t.S().prims[6].kind === 'free', 'free stroke kept');
  t.png('out/10-shapes.png');
  // a dot is not a stroke
  t.strokeWorld([[5, 5], [5.02, 5.01]]);
  ok(t.S().prims.length === 7 && t.hidden('fit'), 'a tap in draw mode adds nothing');
  // two-finger pinch does not draw and zooms
  const s1 = t.view().s;
  t.pinch([150, 300], [250, 300], [100, 300], [300, 300]);
  ok(t.S().prims.length === 7 && t.hidden('fit') && near(t.view().s, s1 * 2, 0.01), 'pinch zooms x2 and draws nothing', t.view().s + ' vs ' + s1);
  t.click('#bFit');
  ok(t.view().s < s1 * 2, 'fit button zooms out');
  // pan with one finger in support mode adds nothing
  t.click('#tools button[data-mode="support"]');
  const ox = t.view().ox; t.drag([200, 200], [260, 240]);
  ok(near(t.view().ox, ox + 60, 1e-6) && t.S().supports.length === 0, 'one-finger drag pans outside draw mode');
  // three fingers, then lifting one, keeps the zoom steady
  t.click('#bFit'); const s3 = t.view().s;
  t.rawEv('pointerdown', 1, 100, 300); t.rawEv('pointerdown', 2, 200, 300); t.rawEv('pointerdown', 3, 300, 500);
  t.rawEv('pointerup', 1, 100, 300); t.rawEv('pointermove', 2, 200, 300); t.rawEv('pointermove', 3, 300, 500);
  ok(near(t.view().s, s3, 1e-6), 'lifting one of three fingers does not jump the zoom', t.view().s + ' vs ' + s3);
  t.rawEv('pointerup', 2, 200, 300); t.rawEv('pointerup', 3, 300, 500);
  // a finger whose lift was never reported must not block the next touch
  t.click('#tools button[data-mode="draw"]');
  const nP = t.S().prims.length;
  t.rawEv('pointerdown', 7, 50, 50, { primary: false });      // stale pointer left behind
  t.strokeWorld(wobble([[-2, -2], [1, -2]], 0.04, 20));
  ok(!t.hidden('fit') && /straight line/.test(t.text('fitText')), 'a lost finger does not block drawing', t.text('fitText'));
  t.clickText('#fitBtns', 'Straighten'); ok(t.S().prims.length === nP + 1, 'line added after the lost finger');
  // pointercancel in the middle of a stroke drops it
  t.rawEv('pointerdown', 1, 100, 100); t.rawEv('pointermove', 1, 150, 100); t.rawEv('pointermove', 1, 220, 100); t.rawEv('pointercancel', 1, 220, 100);
  ok(t.hidden('fit') && t.S().prims.length === nP + 1, 'a cancelled stroke adds nothing');
  ok(t.errors.length === 0, 'no errors in shapes run', t.errors);
  t.close();

  // ---------- D. ask switch off: straightens at once ----------
  t = open();
  await t.wait(120);
  t.click('#bMenu'); ok(!t.hidden('menu') && !t.hidden('backdrop') && !/Preset|Elastic modulus|Grid size/.test(t.text('menu')), 'menu opens, with the examples and no values'); t.click('#menu [data-close]'); t.click('#bParams'); ok(!t.hidden('params2') && !t.hidden('backdrop'), 'Parameters opens');
  ok(t.doc.getElementById('preset').options.length === 6 && t.doc.getElementById('preset').value === '0', 'presets listed', t.doc.getElementById('preset').value);
  const sw = t.doc.getElementById('swAsk'); sw.checked = false; sw.dispatchEvent(new t.win.Event('change', { bubbles: true }));
  t.click('#params2 [data-close]');
  t.strokeWorld(wobble([[0, 0], [0.05, 2.96]], 0.05, 24));
  ok(t.hidden('fit') && t.S().prims.length === 1 && JSON.stringify(t.S().prims[0].pts) === '[[0,0],[0,3]]', 'with asking off the line is straightened at once', JSON.stringify(t.S().prims));
  ok(!t.hidden('toast') && !t.doc.getElementById('toastBtn').hidden && t.text('toastBtn') === 'Undo', 'toast offers undo');
  t.click('#toastBtn'); ok(t.S().prims.length === 0, 'toast undo works');
  t.close();

  // ---------- E. messages when something is missing ----------
  t = open();
  await t.wait(120);
  t.click('#bSolve'); ok(/Draw a structure first/.test(t.text('toastText')) && t.ui().mode === 'draw', 'solve on empty explains', t.text('toastText'));
  t.strokeWorld(wobble([[0, 0], [4, 0]], 0.05, 24)); t.click('#bSolve');
  ok(t.S().prims.length === 1 && /Add at least one support/.test(t.text('toastText')), 'solve accepts pending and asks for a support', t.text('toastText'));
  t.click('#tools button[data-mode="support"]'); t.click('[data-sup="pin"]'); t.tapWorld([0, 0]); t.click('#bSolve');
  ok(/Add a load/.test(t.text('toastText')), 'asks for a load', t.text('toastText'));
  t.click('#tools button[data-mode="load"]'); t.tapWorld([2, 0]);
  ok(t.S().ploads.length === 1 && t.S().ploads[0].x === 2, 'load at midspan');
  t.click('#bSolve');
  ok(/slide or spin/.test(t.text('toastText')) && t.ui().mode !== 'result', 'unstable structure explained', t.text('toastText'));
  t.png('out/11-unstable.png');
  t.click('#tools button[data-mode="support"]'); t.click('[data-sup="rollerY"]'); t.tapWorld([4, 0]); t.click('#bSolve');
  const ss = 10e3 * 64 / (48 * 210e9 * 1943e-8) * 1e3;
  ok(t.ui().mode === 'result' && near(t.ui().result.maxDisp * 1e3, ss, 0.01), 'simply supported beam PL^3/48EI', t.ui().result && t.ui().result.maxDisp * 1e3 + ' vs ' + ss);
  await t.wait(900); t.png('out/12-ss-result.png');
  // changing support type by tapping again
  t.click('#tools button[data-mode="support"]'); t.click('[data-sup="clamp"]'); t.tapWorld([0, 0]);
  ok(t.S().supports.length === 2 && t.S().supports[0].type === 'clamp', 'tap replaces the support type');
  // moment load and a second component on the same point
  t.click('#tools button[data-mode="load"]'); t.click('[data-dir="cw"]');
  ok(t.text('loadUnit') === 'kN·m', 'moment unit', t.text('loadUnit'));
  t.setInput('loadVal', 4); t.tapWorld([2, 0]);
  ok(t.S().ploads.length === 1 && t.S().ploads[0].m === -4 && t.S().ploads[0].fy === -10, 'moment added to the same point', JSON.stringify(t.S().ploads));
  t.click('[data-dir="right"]'); t.setInput('loadVal', ''); t.tapWorld([2, 0]);
  ok(/above zero/.test(t.text('toastText')) && t.S().ploads[0].fx === 0, 'empty value refused', t.text('toastText'));
  t.png('out/13-moment.png');
  // erase a point load
  t.click('#tools button[data-mode="erase"]'); t.tapWorld([2, 0], [3, -3]);
  ok(t.S().ploads.length === 0 && t.S().prims.length === 1, 'erase removes the point load, not the beam');
  ok(t.errors.length === 0, 'no errors in messages run', t.errors);
  t.close();

  // ---------- F. examples, settings, clear ----------
  t = open({ dark: true });
  await t.wait(120);
  for (const ex of ['cantilever', 'portal', 'ring']) {
    t.click('#bMenu'); t.click('[data-ex="' + ex + '"]');
    ok(t.hidden('menu') && t.S().prims.length > 0, ex + ' example loads');
    t.click('#bSolve'); ok(t.ui().mode === 'result', ex + ' example solves', t.text('toastText'));
    await t.wait(900); t.png('out/20-' + ex + '-dark.png');
  }
  const ring = 20e3 * Math.pow(1.5, 3) / (210e9 * 1943e-8);   // PR^3/EI
  ok(t.ui().result.maxDisp > 0 && isFinite(t.ui().result.maxDisp), 'ring result finite', t.ui().result.maxDisp);
  t.click('#bMenu'); t.click('[data-ex="cantilever"]');
  t.click('#bParams');
  const pre = t.doc.getElementById('preset'); pre.value = '3'; pre.dispatchEvent(new t.win.Event('change', { bubbles: true }));
  ok(t.api().cfg.E === 11 && t.api().cfg.A === 200 && t.api().cfg.I === 6667 && t.doc.getElementById('inE').value === '11', 'timber preset applied', JSON.stringify(t.api().cfg));
  t.setInput('inI', 13334, 'change');
  ok(t.api().cfg.I === 13334 && t.doc.getElementById('preset').value === '-1', 'custom section value');
  t.setInput('inE', -5, 'change');
  ok(t.api().cfg.E === 11 && t.doc.getElementById('inE').value === '11', 'bad E refused');
  t.click('#params2 [data-close]'); t.click('#bSolve');
  const timber = 10e3 * 64 / (3 * 11e9 * 13334e-8) * 1e3;
  ok(near(t.ui().result.maxDisp * 1e3, timber, 0.01), 'result follows the chosen material', t.ui().result.maxDisp * 1e3 + ' vs ' + timber);
  t.click('#bParams'); t.click('#bClear');
  ok(t.S().prims.length === 1 && /again/.test(t.text('bClear')), 'clear asks for a second tap');
  t.click('#bClear');
  ok(t.S().prims.length === 0 && t.hidden('params2') && t.ui().mode === 'draw', 'clear empties the sketch');
  t.click('#bUndo'); ok(t.S().prims.length === 1, 'clear can be undone');
  // Clear all on the Erase tool's row: same clearing, two taps, Undo brings everything back
  t.click('#bMenu'); t.click('[data-ex="portal"]');                  // lines, supports, a point load and a surface load
  t.click('#tools button[data-mode="erase"]');
  const ca = t.doc.getElementById('bClearAll'), full = JSON.stringify(t.S()), S0 = t.S();
  ok(S0.prims.length === 3 && S0.supports.length === 2 && S0.ploads.length === 1 && S0.dloads.length === 1, 'clear all: the portal has every kind of item');
  ok(!t.hidden('oErase') && ca && !ca.hidden && t.text('bClearAll') === 'Clear all', 'clear all sits on the erase row', ca && t.text('bClearAll'));
  t.click('#bClearAll');
  ok(JSON.stringify(t.S()) === full && /again/.test(t.text('bClearAll')) && ca.classList.contains('on'), 'clear all asks for a second tap', t.text('bClearAll'));
  t.tapWorld([40, 40]);                                               // a tap on empty space calls it off
  ok(JSON.stringify(t.S()) === full && t.text('bClearAll') === 'Clear all' && !ca.classList.contains('on'), 'a tap on the drawing calls clear all off', t.text('bClearAll'));
  t.click('#bClearAll'); t.click('#bClearAll');                       // a double tap is not a yes
  ok(JSON.stringify(t.S()) === full && /again/.test(t.text('bClearAll')), 'a quick double tap does not clear', t.text('bClearAll'));
  await t.wait(450); t.click('#bClearAll');
  ok(false === t.hidden('oDraw') && t.ui().mode === 'draw', 'clear all goes to Draw');
  let SC = t.S();
  ok(!SC.prims.length && !SC.supports.length && !SC.ploads.length && !SC.dloads.length, 'clear all empties lines, supports and loads', JSON.stringify(SC));
  ok(/Sketch cleared/.test(t.text('toastText')) && !t.hidden('toast') && t.text('toastBtn') === 'Undo' && t.text('bClearAll') === 'Clear all', 'clear all says so and offers Undo', t.text('toastText'));
  t.click('#toastBtn');
  ok(JSON.stringify(t.S()) === full, 'Undo on the message brings the whole sketch back', JSON.stringify(t.S()));
  t.click('#tools button[data-mode="erase"]'); t.click('#bClearAll');
  t.click('#tools button[data-mode="support"]'); t.click('#tools button[data-mode="erase"]');
  ok(JSON.stringify(t.S()) === full && t.text('bClearAll') === 'Clear all', 'changing tool calls clear all off', t.text('bClearAll'));
  t.click('#bClearAll'); t.strokeWorld([[40, 40], [41, 41], [43, 42], [46, 44]]);   // moving the view between the taps calls it off as well
  ok(JSON.stringify(t.S()) === full && t.text('bClearAll') === 'Clear all', 'a drag on the drawing calls clear all off', t.text('bClearAll'));
  t.click('#bClearAll'); t.click('#bMenu'); t.click('#menu [data-close]'); t.click('#bClearAll');
  ok(JSON.stringify(t.S()) === full && /again/.test(t.text('bClearAll')), 'after a visit to the menu one tap only asks again', t.text('bClearAll'));
  await t.wait(450); t.click('#bClearAll');                           // armed, then cleared
  ok(t.S().prims.length === 0, 'clear all works again after being called off');
  t.click('#bUndo');
  ok(JSON.stringify(t.S()) === full, 'the top Undo button brings the whole sketch back too');
  t.click('#tools button[data-mode="erase"]'); t.click('#bClearAll'); await t.wait(3700);
  ok(JSON.stringify(t.S()) === full && t.text('bClearAll') === 'Clear all' && !ca.classList.contains('on'), 'clear all goes back by itself after a pause', t.text('bClearAll'));
  t.click('#bClearAll');
  ok(JSON.stringify(t.S()) === full && /again/.test(t.text('bClearAll')), 'after the pause one tap only asks again');
  await t.wait(450); t.click('#bClearAll'); t.click('#tools button[data-mode="erase"]');
  const undoBefore = t.doc.getElementById('bUndo').disabled;
  t.click('#bClearAll');
  ok(/nothing to clear/i.test(t.text('toastText')) && t.text('bClearAll') === 'Clear all' && t.ui().mode === 'erase' && t.doc.getElementById('bUndo').disabled === undoBefore, 'clear all on an empty sketch only says so', t.text('toastText'));
  t.click('#bUndo'); ok(JSON.stringify(t.S()) === full, 'still one Undo back to the full sketch');
  t.click('#bParams'); t.click('#bClear'); t.click('#bClear');
  ok(t.S().prims.length === 0 && t.hidden('params2'), 'the button in Parameters still clears');
  t.click('#bUndo'); t.click('#bUndo');                              // back to the single beam the next checks expect
  ok(t.S().prims.length === 1, 'back to the sketch before the portal');
  // grid size and snap chip
  t.click('#bParams'); const sg = t.doc.getElementById('selGrid'); sg.value = '0.25'; sg.dispatchEvent(new t.win.Event('change', { bubbles: true })); t.click('#params2 [data-close]');
  ok(/0\.25 m/.test(t.text('tSnap')), 'grid chip shows the size', t.text('tSnap'));
  t.click('#tSnap'); ok(t.api().cfg.gridSnap === false && !t.doc.getElementById('tSnap').classList.contains('on'), 'snap chip toggles');
  ok(t.errors.length === 0, 'no errors in examples run', t.errors);
  t.close();

  // ---------- G. narrow and wide screens, different pixel ratios ----------
  for (const o of [{ w: 320, h: 420, dpr: 3 }, { w: 844, h: 300, dpr: 1 }, { w: 1024, h: 700, dpr: 1.5 }]) {
    t = open(o); await t.wait(120);
    t.click('#bMenu'); t.click('[data-ex="portal"]'); t.click('#bSolve');
    ok(t.ui().mode === 'result' && t.errors.length === 0, 'portal on ' + o.w + 'x' + o.h, t.errors);
    const b = t.w2s([0, 0]), c = t.w2s([5, 3]);
    ok(b[0] > 20 && c[0] < o.w - 20 && c[1] > 20 && b[1] < o.h - 20, 'portal fits on ' + o.w + 'x' + o.h, JSON.stringify([b, c]));
    await t.wait(800); t.png('out/30-portal-' + o.w + '.png');
    t.close();
  }

  // ---------- H. fixes after the independent review ----------
  t = open(); await t.wait(120);
  // a prompt stays open through a pinch and a tap, and is only taken when the next stroke is really drawn
  t.strokeWorld(wobble([[0.05, 0.04], [3.96, -0.05]], 0.07, 30));
  ok(!t.hidden('fit') && t.S().prims.length === 0, 'H prompt open, nothing added');
  ok(!t.doc.getElementById('bUndo').disabled && t.doc.getElementById('bRedo').disabled, 'H undo is live while a prompt is open');
  t.pinch([150, 200], [250, 200], [120, 200], [280, 200]);
  ok(!t.hidden('fit') && t.S().prims.length === 0 && !!t.ui().pending, 'H a pinch does not accept the proposal');
  t.tapScreen(60, 60);
  ok(!t.hidden('fit') && t.S().prims.length === 0 && !!t.ui().pending, 'H a tap does not accept the proposal');
  t.click('#bFit');
  t.click('#bUndo');
  ok(t.hidden('fit') && t.S().prims.length === 0 && !t.ui().pending, 'H undo with a prompt open only drops the stroke');
  ok(t.doc.getElementById('bUndo').disabled, 'H nothing left to undo');
  // card moves away from a stroke drawn low on the screen
  const lowY = t.H ? t.H : 600;
  t.strokeScreen([[60, 80], [120, 82], [200, 79], [300, 81]]);
  ok(!t.doc.getElementById('fit').classList.contains('top'), 'H card at the bottom for a stroke near the top');
  t.clickText('#fitBtns', 'Discard');
  const cvH = t.doc.getElementById('cv').getBoundingClientRect().height || 500;
  t.strokeScreen([[60, cvH - 60], [120, cvH - 62], [200, cvH - 59], [300, cvH - 61]]);
  ok(t.doc.getElementById('fit').classList.contains('top'), 'H card at the top for a stroke near the bottom');
  t.clickText('#fitBtns', 'Discard');
  ok(t.S().prims.length === 0, 'H still empty');
  // picking grid points along a member
  t.strokeWorld(wobble([[0.03, 0.02], [3.98, -0.03]], 0.05, 30)); t.clickText('#fitBtns', 'Straighten');
  t.click('#bFit');
  t.click('#tools button[data-mode="support"]'); t.click('[data-sup="pin"]');
  t.tapWorld([0, 0]);
  t.click('[data-sup="rollerY"]'); t.tapWorld([4, 0]);
  t.click('#tools button[data-mode="load"]');
  t.tapWorld([1.52, 0.03]);
  ok(t.S().ploads.length === 1 && near(t.S().ploads[0].x, 1.5, 1e-9) && t.S().ploads[0].y === 0, 'H load lands on the 1.5 m grid point', JSON.stringify(t.S().ploads));
  t.tapWorld([0.46, -0.02]);
  ok(t.S().ploads.length === 2 && near(t.S().ploads[1].x, 0.5, 1e-9), 'H load lands on the 0.5 m grid point, not the end', JSON.stringify(t.S().ploads));
  t.click('#bUndo'); t.click('#bUndo');
  t.tapWorld([2, 0]);
  // result follows a material change made while it is showing
  t.click('#bSolve');
  const d1 = t.ui().result.maxDisp, ssb = 10e3 * 64 / (48 * 210e9 * 1943e-8) * 1e3;
  ok(near(d1 * 1e3, ssb, 0.01), 'H simply supported beam matches PL3/48EI', d1 * 1e3 + ' vs ' + ssb);
  t.click('#bParams'); t.setInput('inI', 3886, 'change');
  ok(t.ui().mode === 'result' && near(t.ui().result.maxDisp, d1 / 2, 1e-9), 'H doubling I halves the shown result at once', t.ui().result.maxDisp + ' vs ' + d1 / 2);
  ok(t.ui().result.I === 3886, 'H the result remembers the section it used');
  t.setInput('inI', 1943, 'change'); t.click('#params2 [data-close]');
  // a member drawn twice is not added twice
  t.click('#tools button[data-mode="draw"]');
  const n0 = t.S().prims.length;
  t.strokeWorld(wobble([[0.04, 0.03], [3.97, 0.02]], 0.05, 30)); t.clickText('#fitBtns', 'Straighten');
  ok(t.S().prims.length === n0 && /already there/.test(t.text('toastText')), 'H the same member drawn again is not added', t.S().prims.length + ' ' + t.text('toastText'));
  // an overlapping longer member does not double the stiffness where it does not overlap
  t.strokeWorld(wobble([[2.02, 0.02], [5.97, -0.02]], 0.05, 30)); t.clickText('#fitBtns', 'Straighten');
  ok(t.S().prims.length === n0 + 1, 'H overlapping member added');
  t.click('#bSolve');
  ok(t.ui().mode === 'result' && t.errors.length === 0, 'H overlapping members solve');
  t.click('#tools button[data-mode="draw"]'); t.click('#bUndo');
  // a tiny stroke with the grid on is explained
  t.strokeWorld([[1.02, 1.02], [1.06, 1.05], [1.1, 1.08], [1.14, 1.1]]);
  ok(t.S().prims.length === n0 && t.hidden('fit'), 'H a stroke shorter than half a grid square adds nothing', t.text('toastText'));
  // a second finger late in a stroke is ignored, the stroke carries on
  const A = t.w2s([0, 2]), B = t.w2s([4, 2]);
  t.rawEv('pointerdown', 1, A[0], A[1]);
  for (let i = 1; i <= 10; i++) t.rawEv('pointermove', 1, A[0] + (B[0] - A[0]) * i / 20, A[1]);
  t.rawEv('pointerdown', 2, A[0] + 30, A[1] + 120, { primary: false });
  t.rawEv('pointermove', 2, A[0] + 34, A[1] + 122, { primary: false });
  for (let i = 11; i <= 20; i++) t.rawEv('pointermove', 1, A[0] + (B[0] - A[0]) * i / 20, A[1]);
  t.rawEv('pointerup', 2, A[0] + 34, A[1] + 122, { primary: false });
  t.rawEv('pointerup', 1, B[0], B[1]);
  ok(!t.hidden('fit') && /straight line \(4 m\)/.test(t.text('fitText')), 'H a resting second finger does not break a stroke', t.text('fitText'));
  t.clickText('#fitBtns', 'Straighten');
  ok(t.S().prims.length === n0 + 1, 'H that stroke was added');
  // a second finger straight after touching down still starts a pinch
  t.pinch([150, 200], [250, 200], [130, 200], [270, 200]);
  ok(t.S().prims.length === n0 + 1 && t.hidden('fit'), 'H two fingers down together still zoom');
  // a load that keeps its flipped side when only the value changes
  t.click('#tools button[data-mode="load"]'); t.click('[data-kind="surface"]'); t.click('[data-dir="normal"]');
  t.tapWorld([2, 2]); t.tapWorld([2, 2]);
  const w1 = t.S().dloads[0].w;
  t.setInput('loadVal', 7); t.tapWorld([2, 2]);
  ok(w1 < 0 && t.S().dloads.length === 1 && t.S().dloads[0].w === -7, 'H changing the value keeps the flipped side', JSON.stringify(t.S().dloads));
  ok(t.errors.length === 0, 'H no errors', t.errors);
  t.close();
  // examples can be undone from the message
  t = open(); await t.wait(120);
  t.click('#bMenu'); t.click('[data-ex="portal"]');
  ok(!t.doc.getElementById('toastBtn').hidden && t.text('toastBtn') === 'Undo', 'H example message offers Undo');
  t.click('#toastBtn');
  ok(t.S().prims.length === 0, 'H Undo on the message removes the example');
  // an unstable sketch and a floating piece get their own messages
  t.strokeWorld(wobble([[0.03, 0.02], [3.98, -0.03]], 0.05, 30)); t.clickText('#fitBtns', 'Straighten');
  t.click('#tools button[data-mode="support"]'); t.click('[data-sup="pin"]'); t.tapWorld([0, 0]);
  t.click('#tools button[data-mode="load"]'); t.tapWorld([4, 0]);
  t.click('#bSolve');
  ok(t.ui().mode !== 'result' && /mechanism|move freely|not held|unstable|support/i.test(t.text('toastText')), 'H one pin alone is reported as not held', t.text('toastText'));
  t.click('#tools button[data-mode="support"]'); t.click('[data-sup="clamp"]'); t.tapWorld([0, 0]);
  t.click('#tools button[data-mode="draw"]');
  t.strokeWorld(wobble([[0.03, 2.02], [3.98, 1.97]], 0.05, 30)); t.clickText('#fitBtns', 'Straighten');
  t.click('#bSolve');
  ok(t.ui().mode !== 'result' && /not joined/.test(t.text('toastText')), 'H a loose second piece is named', t.text('toastText'));
  ok(t.errors.length === 0, 'H no errors (2)', t.errors);
  t.close();
  // ---------- L. loads on one span, and along a direction vector ----------
  t = open();
  await t.wait(120);
  t.click('#bMenu'); t.click('[data-ex="cantilever"]');
  t.click('#tools button[data-mode="load"]');
  ok(t.hidden('pick2') && t.hidden('vec2'), 'L point load hides the span picker and the vector row');
  t.tapWorld([2, 0]);
  ok(t.S().ploads.length === 2, 'L a second point load in the middle makes a joint', JSON.stringify(t.S().ploads));
  t.click('[data-kind="surface"]');
  ok(!t.hidden('pick2'), 'L surface load shows Whole member / One span');
  t.click('[data-pick="span"]'); t.setInput('loadVal', 5); t.click('[data-dir="down"]');
  t.tapWorld([1, 0]);
  let dl = t.S().dloads;
  ok(dl.length === 1 && dl[0].s0 === 0 && Math.abs(dl[0].s1 - 2) < 1e-9 && /span from 0 to 2 m/.test(t.text('toastText')), 'L the load goes on the span from the clamp to the middle', JSON.stringify(dl) + t.text('toastText'));
  t.click('#bSolve');
  let R = t.ui().result.reactions[0];
  ok(t.ui().mode === 'result' && near(R.ry, 30, 1e-9) && near(R.m, 70, 1e-9), 'L clamp takes 10 + 10 + 5 x 2 = 30 kN and 40 + 20 + 10 = 70 kN·m', JSON.stringify(R));
  t.click('#tools button[data-mode="load"]'); t.click('[data-kind="point"]'); t.click('[data-dir="vec"]');
  ok(!t.hidden('vec2') && t.doc.getElementById('v2x').value === '1' && t.doc.getElementById('v2y').value === '1', 'L the vector row shows with (1, 1)');
  t.setInput('loadVal', 100);
  ok(/x 70\.711, y 70\.711 kN/.test(t.text('v2Comp')), 'L the x and y parts show next to the value', t.text('v2Comp'));
  t.tapWorld([4, 0]);
  let tip = t.S().ploads.find((l) => l.x === 4);
  ok(near(tip.fx, 70.7107, 1e-3) && near(tip.fy, 70.7107, 1e-3) && tip.d.join() === '1,1' && /along \(1, 1\) added: x 70\.711, y 70\.711 kN/.test(t.text('toastText')), 'L 100 kN along (1, 1) at the tip', JSON.stringify(tip) + t.text('toastText'));
  t.frame && t.frame();
  t.setInput('v2x', 0); t.setInput('v2y', 0);
  ok(/at least one value/.test(t.text('v2Comp')), 'L a zero vector says so');
  t.tapWorld([2, 0]);
  ok(/vector is zero/.test(t.text('toastText')) && t.S().ploads.find((l) => l.x === 2).fy === -10, 'L a zero vector is refused', t.text('toastText'));
  t.setInput('v2x', 0); t.setInput('v2y', -1);
  t.click('[data-kind="surface"]'); t.click('[data-dir="vec"]'); t.setInput('loadVal', 3);
  t.tapWorld([3, 0]);
  dl = t.S().dloads;
  ok(dl.length === 2 && dl[1].dir === 'vec' && dl[1].d.join() === '0,-1' && Math.abs(dl[1].s0 - 2) < 1e-9 && Math.abs(dl[1].s1 - 4) < 1e-9, 'L a vector load on the outer span', JSON.stringify(dl));
  t.click('#bSolve');
  R = t.ui().result.reactions[0];
  ok(near(R.ry, 20 - 70.7107 + 6, 1e-3) && near(R.rx, -70.7107, 1e-3), 'L the vector replaces the tip load: 10 + 10 - 70.7 + 3 x 2', JSON.stringify(R));
  t.click('#tools button[data-mode="erase"]'); t.tapWorld([1, 0]);
  ok(t.S().dloads.length === 1 && t.S().dloads[0].dir === 'vec', 'L erase removes only the span tapped', JSON.stringify(t.S().dloads));
  t.click('#bUndo');
  ok(t.S().dloads.length === 2, 'L undo brings it back');
  t.click('#tools button[data-mode="load"]'); t.click('[data-pick="member"]'); t.click('[data-dir="down"]'); t.setInput('loadVal', 2); t.tapWorld([1, 0]);
  ok(t.S().dloads.length === 3 && t.S().dloads[2].s0 === undefined, 'L a whole-member load sits beside the span loads');
  t.click('#bSolve');
  ok(near(t.ui().result.reactions[0].ry, 20 - 70.7107 + 6 + 8, 1e-3), 'L and adds 2 x 4 = 8 kN', JSON.stringify(t.ui().result.reactions[0]));
  // a ring: a span between the clamp at the bottom and the load at the top
  t.click('#bMenu'); t.click('[data-ex="ring"]');
  t.click('#tools button[data-mode="load"]'); t.click('[data-kind="surface"]'); t.click('[data-pick="span"]'); t.click('[data-dir="normal"]'); t.setInput('loadVal', 4);
  t.tapWorld([1.5, 0]);
  dl = t.S().dloads;
  const Lr = 2 * Math.PI * 1.5;
  ok(dl.length === 1 && dl[0].s0 !== undefined && near(Math.abs(dl[0].s1 - dl[0].s0), Lr / 2, 0.05), 'L on a ring the span is half of it', JSON.stringify(dl));
  t.click('#bSolve');
  ok(t.ui().mode === 'result' && isFinite(t.ui().result.maxDisp), 'L the ring solves', t.text('toastText'));
  t.click('#tools button[data-mode="load"]'); t.click('[data-pick="span"]'); t.tapWorld([-1.5, 0]);
  ok(t.S().dloads.length === 2 && Math.abs(t.S().dloads[1].s0 - t.S().dloads[0].s0) > 1, 'L the other half is its own span', JSON.stringify(t.S().dloads));
  t.click('#bSolve');
  ok(t.ui().mode === 'result' && Math.abs(t.ui().result.reactions[0].rx) < 1e-6 * Math.abs(t.ui().result.reactions[0].ry || 1) + 1e-9, 'L pressure all round a ring, with the point load: no sideways reaction', JSON.stringify(t.ui().result.reactions[0]));
  t.png('out/30-span-ring.png');
  ok(t.errors.length === 0, 'L no errors', t.errors);
  t.close();

  // ---------- M. the same on the portal and on a sketch drawn by hand ----------
  t = open();
  await t.wait(120);
  t.click('#bMenu'); t.click('[data-ex="portal"]');
  t.click('#bSolve');
  const rx0 = t.ui().result.reactions.reduce((a, r) => a + (r.rx || 0), 0);
  const col = t.S().prims.find((p) => p.kind === 'line' && Math.abs(p.pts[0][0] - p.pts[1][0]) < 1e-9);
  const cx = col.pts[0][0], cyl = Math.min(col.pts[0][1], col.pts[1][1]), cyh = Math.max(col.pts[0][1], col.pts[1][1]);
  t.click('#tools button[data-mode="load"]'); t.click('[data-kind="surface"]'); t.click('[data-pick="span"]'); t.click('[data-dir="vec"]');
  t.setInput('v2x', 1); t.setInput('v2y', 0); t.setInput('loadVal', 5);
  t.tapWorld([cx, (cyl + cyh) / 2]);
  let dm = t.S().dloads[t.S().dloads.length - 1];
  ok(dm.dir === 'vec' && dm.d.join() === '1,0', 'M portal: a sideways vector load on a column', JSON.stringify(dm));
  t.click('#bSolve');
  const spanL = dm.s0 === undefined ? cyh - cyl : Math.abs(dm.s1 - dm.s0), rx1 = t.ui().result.reactions.reduce((a, r) => a + (r.rx || 0), 0);
  ok(t.ui().mode === 'result' && near(rx1 - rx0, -5 * spanL, 1e-6), 'M portal: the supports take 5 kN/m times its length sideways', (rx1 - rx0) + ' vs ' + (-5 * spanL));
  ok(t.errors.length === 0, 'M portal: no errors', t.errors);
  t.close();
  t = open();
  await t.wait(120);
  t.strokeWorld(wobble([[0.03, 0.04], [-0.02, 2.96]], 0.05, 30)); t.clickText('#fitBtns', 'Straighten');
  t.strokeWorld(wobble([[0.02, 3.03], [3.96, 2.97]], 0.05, 30)); t.clickText('#fitBtns', 'Straighten');
  ok(t.S().prims.length === 2, 'M sketch: an L drawn by hand', JSON.stringify(t.S().prims.map((p) => p.pts)));
  t.click('#tools button[data-mode="support"]'); t.click('[data-sup="clamp"]'); t.tapWorld([0, 0]);
  t.click('#tools button[data-mode="load"]'); t.click('[data-kind="point"]'); t.click('[data-dir="down"]'); t.setInput('loadVal', 10); t.tapWorld([2, 3]);
  t.click('[data-dir="vec"]'); t.setInput('v2x', 1); t.setInput('v2y', -1); t.tapWorld([4, 3]);
  t.click('[data-kind="surface"]'); t.click('[data-pick="span"]'); t.click('[data-dir="down"]'); t.setInput('loadVal', 5); t.tapWorld([1, 3]);
  const ds = t.S().dloads;
  ok(ds.length === 1 && Math.abs(Math.min(ds[0].s0, ds[0].s1)) < 1e-6 && Math.abs(Math.max(ds[0].s0, ds[0].s1) - 2) < 1e-6, 'M sketch: the span load covers the 2 m up to the point load', JSON.stringify(ds));
  t.click('#bSolve');
  const RS = t.ui().result.reactions[0];
  ok(t.ui().mode === 'result' && near(RS.ry, 10 + 10 / Math.SQRT2 + 10, 1e-3) && near(RS.rx, -10 / Math.SQRT2, 1e-3), 'M sketch: clamp takes 10 + 7.07 + 5 x 2 up and 7.07 sideways', JSON.stringify(RS));
  ok(t.errors.length === 0, 'M sketch: no errors', t.errors);
  t.close();

  // ---------- N. Select first: points, members and spans by tap or box, then a support or load on all of them ----------
  t = open();
  await t.wait(120);
  ok(t.buttons('#tools').join() === 'Draw,Select,Support,Load,Erase,Solve,Modes', 'N tools: Select comes before Support and Load', t.buttons('#tools').join());
  t.click('#bMenu'); t.click('[data-ex="portal"]');
  t.click('#tools button[data-mode="select"]');
  const on = (sel) => t.doc.querySelector(sel).classList.contains('on');
  ok(!t.hidden('oSelect') && t.hidden('oSupport') && on('[data-sel="point"]') && on('[data-way="tap"]') && /Tap points/.test(t.text('selTxt')) && t.hidden('bSelClr'), 'N Select row: Point and Tap, with a hint', t.text('selTxt'));
  t.tapWorld([0, 3]); t.tapWorld([5, 3]);
  ok(t.ui().sel.P.length === 2 && t.text('selTxt') === '2 points selected' && !t.hidden('bSelClr'), 'N two points selected by tap', t.text('selTxt'));
  t.tapWorld([0, 3]);
  ok(t.ui().sel.P.length === 1 && /Dropped/.test(t.text('toastText')), 'N a second tap drops one', t.text('toastText'));
  t.tapWorld([0, 3]);
  t.tapWorld([2.5, 1.5]);
  ok(t.ui().sel.P.length === 2 && /Tap a point/.test(t.text('toastText')), 'N a tap on nothing selects nothing');
  ok(t.S().supports.length === 2 && t.S().ploads.length === 1, 'N selecting changes nothing in the sketch');
  // supports: the two feet by box
  t.click('#bSelClr'); ok(t.ui().sel.P.length === 0 && t.hidden('bSelClr'), 'N Clear selection');
  t.click('[data-way="box"]'); ok(on('[data-way="box"]') && /Drag a box/.test(t.text('selTxt')), 'N Box way');
  t.drag(t.w2s([-0.6, -0.6]), t.w2s([5.6, 0.6]));
  ok(t.ui().sel.P.length === 2 && t.ui().sel.P.every((p) => p[1] === 0) && /Added 2 points/.test(t.text('toastText')), 'N the box takes the two feet only', JSON.stringify(t.ui().sel.P) + t.text('toastText'));
  ok(t.ui().box === null && t.S().supports.length === 2, 'N the box is gone after the drag');
  t.drag(t.w2s([-0.6, -0.6]), t.w2s([5.6, 0.6]));
  ok(t.ui().sel.P.length === 2 && /No point/.test(t.text('toastText')), 'N a second box adds nothing twice', t.text('toastText'));
  t.click('#tools button[data-mode="support"]');
  ok(!t.hidden('bSupSel') && t.text('bSupSel') === 'Put on 2 points', 'N Support row offers Put on 2 points', t.text('bSupSel'));
  t.click('[data-sup="clamp"]'); t.click('#bSupSel');
  ok(t.S().supports.length === 2 && t.S().supports.every((s) => s.type === 'clamp') && /Clamp put on 2 points/.test(t.text('toastText')), 'N both feet become clamps', JSON.stringify(t.S().supports));
  t.click('#bSupSel'); ok(/already on every/.test(t.text('toastText')), 'N putting the same again says so');
  t.click('#bSolve'); ok(t.ui().mode === 'result', 'N portal with clamped feet solves');
  // members: the beam by box
  t.click('#tools button[data-mode="select"]'); t.click('#bSelClr'); t.click('[data-sel="member"]');
  t.drag(t.w2s([-0.5, 2.5]), t.w2s([5.5, 3.5]));
  ok(t.ui().sel.E.length === 1 && t.ui().sel.E[0].prim === 2 && t.ui().sel.E[0].s0 === undefined, 'N the box takes the beam, not the columns that stick out', JSON.stringify(t.ui().sel.E));
  t.click('#tools button[data-mode="load"]'); t.click('[data-kind="point"]');
  ok(t.hidden('bLoadSel'), 'N a point load has no points to go on');
  t.click('[data-kind="surface"]'); t.click('[data-dir="down"]'); t.setInput('loadVal', 8);
  ok(!t.hidden('bLoadSel') && t.text('bLoadSel') === 'Put on 1 member', 'N Load row offers Put on 1 member', t.text('bLoadSel'));
  t.click('#bLoadSel');
  ok(t.S().dloads.length === 1 && t.S().dloads[0].w === 8 && /8 kN\/m put on 1 member/.test(t.text('toastText')), 'N the beam load becomes 8 kN/m', JSON.stringify(t.S().dloads) + t.text('toastText'));
  t.click('#bSolve');
  let sumY = t.ui().result.reactions.reduce((a, r) => a + (r.ry || 0), 0), sumX = t.ui().result.reactions.reduce((a, r) => a + (r.rx || 0), 0);
  ok(near(sumY, 40, 1e-6) && near(sumX, -10, 1e-6), 'N supports take 8 x 5 = 40 kN up and the 10 kN side load', sumY + ' ' + sumX);
  // spans: a member with no joints along it counts as one span
  t.click('#tools button[data-mode="select"]'); t.click('#bSelClr'); t.click('[data-sel="span"]'); t.click('[data-way="tap"]');
  t.tapWorld([2.5, 3]);
  ok(t.ui().sel.E.length === 1 && t.ui().sel.E[0].s0 === undefined && /no joints along it/.test(t.text('toastText')), 'N a span tap on a beam with no joints takes all of it', t.text('toastText'));
  t.tapWorld([2.5, 3]); ok(t.ui().sel.E.length === 0, 'N and a second tap drops it');
  t.click('[data-way="box"]'); t.drag(t.w2s([-0.5, -0.5]), t.w2s([0.5, 3.5]));
  ok(t.ui().sel.E.length === 1 && t.ui().sel.E[0].prim === 1, 'N the box takes the left column', JSON.stringify(t.ui().sel.E));
  t.click('#tools button[data-mode="load"]'); t.click('[data-dir="vec"]'); t.setInput('v2x', 1); t.setInput('v2y', 0); t.setInput('loadVal', 2);
  ok(t.text('bLoadSel') === 'Put on 1 member', 'N it is put on as a member', t.text('bLoadSel'));
  t.click('#bLoadSel');
  t.click('#bSolve');
  sumX = t.ui().result.reactions.reduce((a, r) => a + (r.rx || 0), 0);
  ok(near(sumX, -10 - 6, 1e-6), 'N a 2 kN/m wind on the 3 m column adds 6 kN sideways', sumX);
  // point loads on several points
  t.click('#tools button[data-mode="select"]'); t.click('#bSelClr'); t.click('[data-sel="point"]'); t.click('[data-way="tap"]');
  t.tapWorld([0, 3]); t.tapWorld([5, 3]);
  t.click('#tools button[data-mode="load"]'); t.click('[data-kind="point"]'); t.click('[data-dir="down"]'); t.setInput('loadVal', 10);
  t.click('#bLoadSel');
  const pl = t.S().ploads;
  ok(pl.length === 2 && pl.find((l) => l.x === 0).fx === 10 && pl.every((l) => l.fy === -10) && /put on 2 points/.test(t.text('toastText')), 'N 10 kN down on both corners, the side load stays', JSON.stringify(pl));
  t.click('#bSolve');
  sumY = t.ui().result.reactions.reduce((a, r) => a + (r.ry || 0), 0);
  ok(near(sumY, 60, 1e-6), 'N supports take 40 + 20 kN', sumY);
  t.click('#bUndo');
  ok(t.S().ploads.length === 1 && t.ui().sel.P.length === 2, 'N Undo takes the loads back and keeps the selection');
  t.click('#tools button[data-mode="load"]'); t.click('[data-dir="vec"]'); t.setInput('v2x', 0); t.setInput('v2y', 0); t.click('#bLoadSel');
  ok(/vector is zero/.test(t.text('toastText')) && t.S().ploads.length === 1, 'N a zero vector is refused');
  t.setInput('loadVal', 0); t.click('[data-dir="down"]'); t.click('#bLoadSel');
  ok(/above zero/.test(t.text('toastText')) && t.S().ploads.length === 1, 'N a zero value is refused');
  // erasing a member drops it from the selection
  t.click('#tools button[data-mode="select"]'); t.click('[data-sel="member"]'); t.tapWorld([2.5, 3]);
  ok(t.ui().sel.E.length === 1, 'N the beam selected again');
  t.click('#tools button[data-mode="erase"]'); t.tapWorld([2.5, 3]); t.tapWorld([2.5, 3]);
  ok(t.S().prims.length === 2 && t.ui().sel.E.length === 0 && t.ui().sel.P.length === 2, 'N erasing the beam drops it from the selection, the points on the columns stay', JSON.stringify(t.ui().sel));
  t.click('#bMenu'); t.click('[data-ex="cantilever"]');
  ok(t.ui().sel.P.length === 0 && t.ui().sel.E.length === 0, 'N an example starts with nothing selected');
  // cantilever: one span of two
  t.click('#tools button[data-mode="support"]'); t.click('[data-sup="rollerY"]'); t.tapWorld([2, 0]);
  t.click('#tools button[data-mode="select"]'); t.click('[data-sel="span"]'); t.click('[data-way="box"]');
  t.drag(t.w2s([1.9, -0.5]), t.w2s([4.3, 0.5]));
  let E = t.ui().sel.E;
  ok(E.length === 1 && near(E[0].s0, 2, 1e-9) && near(E[0].s1, 4, 1e-9), 'N cantilever: the box takes the outer span', JSON.stringify(E));
  t.drag(t.w2s([1.5, -0.5]), t.w2s([3, 0.5]));
  ok(t.ui().sel.E.length === 1 && /No span/.test(t.text('toastText')), 'N a box that cuts a span takes nothing', t.text('toastText'));
  t.click('#tools button[data-mode="load"]'); t.click('[data-kind="surface"]'); t.click('[data-dir="down"]'); t.setInput('loadVal', 3);
  ok(t.text('bLoadSel') === 'Put on 1 span', 'N Put on 1 span', t.text('bLoadSel'));
  t.click('#bLoadSel');
  ok(t.S().dloads.length === 1 && t.S().dloads[0].s0 === 2 && t.S().dloads[0].s1 === 4, 'N the load sits on that span', JSON.stringify(t.S().dloads));
  t.click('#bSolve');
  sumY = t.ui().result.reactions.reduce((a, r) => a + (r.ry || 0), 0);
  ok(t.ui().mode === 'result' && near(sumY, 16, 1e-6), 'N cantilever: 10 + 3 x 2 kN', sumY);
  // a tap in Box way still selects, and a pinch draws no box
  t.click('#tools button[data-mode="select"]'); t.click('#bSelClr'); t.tapWorld([1, 0]);
  ok(t.ui().sel.E.length === 1 && near(t.ui().sel.E[0].s1, 2, 1e-9), 'N a tap in Box way selects the inner span', JSON.stringify(t.ui().sel.E));
  const v0 = t.view().s;
  t.pinch([150, 300], [250, 300], [120, 300], [280, 300]);
  ok(t.ui().sel.E.length === 1 && t.ui().box === null && t.view().s > v0, 'N a pinch zooms and selects nothing');
  ok(t.errors.length === 0, 'N portal and cantilever: no errors', t.errors);
  t.close();
  // the ring: both halves by one box, then the four quarter points
  t = open();
  await t.wait(120);
  t.click('#bMenu'); t.click('[data-ex="ring"]');
  t.click('#tools button[data-mode="select"]'); t.click('[data-sel="span"]'); t.click('[data-way="box"]');
  t.drag(t.w2s([-2, -2]), t.w2s([2, 2]));
  ok(t.ui().sel.E.length === 2 && t.ui().sel.E.every((e) => e.s0 !== undefined), 'N ring: the box takes both halves', JSON.stringify(t.ui().sel.E));
  t.rawEv('pointerdown', 1, ...t.w2s([-2.1, -2.1])); for (let i = 1; i <= 6; i++) t.rawEv('pointermove', 1, ...t.w2s([-2.1 + 0.6 * i, -2.1 + 0.6 * i]));
  ok(t.ui().box !== null, 'N a box shows while dragging');
  t.png('out/40-select-ring-box.png');
  t.rawEv('pointerup', 1, ...t.w2s([1.5, 1.5]));
  t.click('#tools button[data-mode="load"]'); t.click('[data-kind="surface"]'); t.click('[data-dir="normal"]'); t.setInput('loadVal', 4);
  ok(t.text('bLoadSel') === 'Put on 2 spans', 'N Put on 2 spans', t.text('bLoadSel'));
  t.click('#bLoadSel');
  ok(t.S().dloads.length === 2 && t.S().dloads.every((d) => d.w === 4 && d.dir === 'normal'), 'N ring: 4 kN/m square to both halves', JSON.stringify(t.S().dloads));
  t.click('#bSolve');
  sumY = t.ui().result.reactions.reduce((a, r) => a + (r.ry || 0), 0);
  ok(t.ui().mode === 'result' && near(sumY, 20, 1e-3), 'N ring: an even pressure adds nothing, the clamp takes the 20 kN', sumY);
  t.click('#tools button[data-mode="select"]'); t.click('#bSelClr'); t.click('[data-sel="point"]');
  t.drag(t.w2s([-2, -2]), t.w2s([2, 2]));
  ok(t.ui().sel.P.length === 4, 'N ring: the box takes the four quarter points', JSON.stringify(t.ui().sel.P));
  t.png('out/41-select-ring-points.png');
  t.click('#tools button[data-mode="support"]'); t.png('out/42-select-ring-support.png');
  ok(t.errors.length === 0, 'N ring: no errors', t.errors);
  t.close();
  // an L drawn by hand: both members by tap, then a load on both
  t = open();
  await t.wait(120);
  t.strokeWorld(wobble([[0.03, 0.04], [-0.02, 2.96]], 0.05, 30)); t.clickText('#fitBtns', 'Straighten');
  t.strokeWorld(wobble([[0.02, 3.03], [3.96, 2.97]], 0.05, 30)); t.clickText('#fitBtns', 'Straighten');
  t.click('#tools button[data-mode="support"]'); t.click('[data-sup="clamp"]'); t.tapWorld([0, 0]);
  t.click('#tools button[data-mode="select"]'); t.click('[data-sel="member"]');
  t.tapWorld([0, 1.5]); t.tapWorld([2, 3]);
  ok(t.ui().sel.E.length === 2, 'N sketch: both members selected');
  t.click('[data-sel="point"]'); t.tapWorld([4, 3]); t.tapWorld([0, 3]);
  ok(t.text('selTxt') === '2 points and 2 members selected', 'N sketch: points and members together', t.text('selTxt'));
  t.png('out/43-select-sketch.png');
  t.click('#tools button[data-mode="load"]'); t.click('[data-kind="surface"]'); t.click('[data-dir="down"]'); t.setInput('loadVal', 2); t.click('#bLoadSel');
  t.click('[data-kind="point"]'); t.click('[data-dir="down"]'); t.setInput('loadVal', 5); t.click('#bLoadSel');
  ok(t.S().dloads.length === 2 && t.S().ploads.length === 2, 'N sketch: a load on each member and point', JSON.stringify(t.S().dloads) + JSON.stringify(t.S().ploads));
  t.click('#bSolve');
  const RL = t.ui().result.reactions[0];
  ok(t.ui().mode === 'result' && near(RL.ry, 2 * 3 + 2 * 4 + 10, 1e-3) && near(RL.rx, 0, 1e-6), 'N sketch: the clamp takes 2 x 7 + 2 x 5 kN', JSON.stringify(RL));
  ok(t.errors.length === 0, 'N sketch: no errors', t.errors);
  t.close();
  // ---------- O. Erase many at once: a box, or the selection; Loads, Supports or Both; Undo ----------
  for (const ex of ['cantilever', 'portal', 'ring']) {
    t = open();
    await t.wait(120);
    t.click('#bMenu'); t.click('[data-ex="' + ex + '"]');
    const n0 = { s: t.S().supports.length, p: t.S().ploads.length, d: t.S().dloads.length, m: t.S().prims.length };
    // add a surface load on every member so each example has all three kinds
    t.click('#tools button[data-mode="select"]'); t.click('[data-sel="member"]'); t.click('[data-way="box"]');
    t.drag(t.w2s([-9, -9]), t.w2s([9, 9]));
    t.click('#tools button[data-mode="load"]'); t.click('[data-kind="surface"]'); t.click('[data-dir="down"]'); t.setInput('loadVal', 2); t.click('#bLoadSel');
    const nd = t.S().dloads.length;
    ok(nd >= 1 && n0.s >= 1 && n0.p >= 1, 'O ' + ex + ': has supports, point loads and surface loads', JSON.stringify(n0) + nd);
    t.click('#tools button[data-mode="erase"]');
    const on = (sel) => t.doc.querySelector(sel).classList.contains('on');
    ok(on('[data-ew="tap"]') && on('[data-rw="both"]') && t.hidden('bRm') && t.hidden('bRmNo') && !t.hidden('bRmSel'), 'O ' + ex + ': Erase row starts on Tap and Both, with On the selection', t.text('eraseHint'));
    t.click('[data-ew="box"]');
    t.drag(t.w2s([-9, -9]), t.w2s([9, 9]));
    const all = n0.s + n0.p + nd;
    ok(!t.hidden('bRm') && t.S().supports.length === n0.s && /Remove \d+ loads? and \d+ supports?/.test(t.text('bRm')), 'O ' + ex + ': the box marks them and removes nothing yet', t.text('bRm'));
    t.png('out/44-erase-box-' + ex + '.png');
    t.click('[data-rw="sup"]');
    ok(t.text('bRm') === 'Remove ' + n0.s + ' support' + (n0.s === 1 ? '' : 's'), 'O ' + ex + ': Supports keeps only the supports', t.text('bRm'));
    t.click('[data-rw="load"]');
    t.click('#bRm');
    ok(t.S().ploads.length === 0 && t.S().dloads.length === 0 && t.S().supports.length === n0.s && t.S().prims.length === n0.m && /Removed/.test(t.text('toastText')), 'O ' + ex + ': Loads removes every load and keeps the supports and members', t.text('toastText'));
    ok(t.hidden('bRm') && t.hidden('bRmNo'), 'O ' + ex + ': nothing is marked after Remove');
    t.click('#toastBtn');
    ok(t.S().ploads.length === n0.p && t.S().dloads.length === nd, 'O ' + ex + ': Undo in the note brings the loads back');
    t.click('[data-rw="both"]'); t.drag(t.w2s([-9, -9]), t.w2s([9, 9])); t.click('#bRm');
    ok(t.S().ploads.length + t.S().dloads.length + t.S().supports.length === 0 && t.S().prims.length === n0.m, 'O ' + ex + ': Both removes all ' + all + ', the members stay');
    t.click('#bUndo');
    ok(t.S().supports.length === n0.s && t.S().ploads.length === n0.p && t.S().dloads.length === nd, 'O ' + ex + ': the Undo button brings all back');
    // an empty box says so; Cancel clears the mark
    t.drag(t.w2s([20, 20]), t.w2s([21, 21]));
    ok(t.hidden('bRm') && /no loads or supports/.test(t.text('toastText')), 'O ' + ex + ': an empty box finds nothing', t.text('toastText'));
    t.click('#bRmNo'); ok(t.hidden('bRmNo'), 'O ' + ex + ': Cancel clears it');
    // on the selection: every member and point selected removes everything
    t.click('#tools button[data-mode="select"]'); t.click('[data-sel="point"]'); t.drag(t.w2s([-9, -9]), t.w2s([9, 9]));
    t.click('#tools button[data-mode="erase"]'); t.click('#bRmSel');
    ok(!t.hidden('bRm') && t.text('bRm') === 'Remove ' + t.text('bRm').slice(7) && /Remove/.test(t.text('bRm')), 'O ' + ex + ': On the selection marks them', t.text('bRm'));
    t.click('#bRm');
    ok(t.S().ploads.length + t.S().dloads.length + t.S().supports.length === 0, 'O ' + ex + ': and Remove takes them', JSON.stringify([t.S().supports, t.S().ploads, t.S().dloads]));
    t.click('#bUndo'); t.click('#bSolve');
    ok(t.ui().mode === 'result', 'O ' + ex + ': after Undo it still solves');
    // a tap in Box way still erases one thing
    t.click('#tools button[data-mode="erase"]');
    const sp = t.S().supports[0]; t.tapWorld([sp.x, sp.y]);
    ok(t.S().supports.length === n0.s - 1 || /again/.test(t.text('toastText')) || t.S().ploads.length < n0.p, 'O ' + ex + ': a tap in Box way still erases', t.text('toastText'));
    ok(t.errors.length === 0, 'O ' + ex + ': no errors', t.errors);
    t.close();
  }
  // portal: the selection removes only what is on it
  t = open();
  await t.wait(120);
  t.click('#bMenu'); t.click('[data-ex="portal"]');
  t.click('#tools button[data-mode="select"]'); t.click('[data-sel="member"]'); t.tapWorld([0, 1.5]); t.tapWorld([5, 1.5]); t.tapWorld([2.5, 3]);
  t.click('#tools button[data-mode="load"]'); t.click('[data-kind="surface"]'); t.click('[data-dir="down"]'); t.setInput('loadVal', 2); t.click('#bLoadSel');
  ok(t.S().dloads.length === 3, 'O portal: a load on each of the three members');
  t.click('#tools button[data-mode="select"]'); t.click('#bSelClr'); t.tapWorld([2.5, 3]); t.click('[data-sel="point"]'); t.tapWorld([0, 0]);
  t.click('#tools button[data-mode="erase"]'); t.click('#bRmSel');
  ok(t.text('bRm') === 'Remove 1 load and 1 support', 'O portal: the beam load and the left support', t.text('bRm'));
  t.click('#bRm');
  ok(t.S().dloads.length === 2 && t.S().dloads.every((d) => d.prim !== 2) && t.S().supports.length === 1 && t.S().supports[0].x === 5 && t.S().ploads.length === 1, 'O portal: the rest stays', JSON.stringify([t.S().dloads, t.S().supports]));
  t.click('#bSelClr'); t.click('#tools button[data-mode="erase"]');
  ok(t.hidden('bRmSel'), 'O On the selection hides with nothing selected');
  t.close();
  // cantilever: a load on one span is on a selection of that span, not of the other
  t = open();
  await t.wait(120);
  t.click('#bMenu'); t.click('[data-ex="cantilever"]');
  t.click('#tools button[data-mode="support"]'); t.click('[data-sup="rollerY"]'); t.tapWorld([2, 0]);
  t.click('#tools button[data-mode="select"]'); t.click('[data-sel="span"]'); t.tapWorld([3, 0]);
  t.click('#tools button[data-mode="load"]'); t.click('[data-kind="surface"]'); t.click('[data-dir="down"]'); t.setInput('loadVal', 3); t.click('#bLoadSel');
  t.click('#tools button[data-mode="select"]'); t.click('#bSelClr'); t.tapWorld([1, 0]);
  t.click('#tools button[data-mode="erase"]'); t.click('#bRmSel');
  ok(t.hidden('bRm') && /no loads or supports/.test(t.text('toastText')), 'O cantilever: the inner span carries nothing', t.text('toastText'));
  t.click('#tools button[data-mode="select"]'); t.tapWorld([3, 0]);
  t.click('#tools button[data-mode="erase"]'); t.click('#bRmSel');
  ok(t.text('bRm') === 'Remove 1 load', 'O cantilever: both spans selected take the outer load', t.text('bRm'));
  t.click('#bRm'); ok(t.S().dloads.length === 0, 'O cantilever: removed');
  ok(t.errors.length === 0, 'O selection: no errors', t.errors);
  t.close();
  // a hand-drawn L: box round the corner takes the load there, not the clamp at the foot
  t = open();
  await t.wait(120);
  t.strokeWorld(wobble([[0.03, 0.04], [-0.02, 2.96]], 0.05, 30)); t.clickText('#fitBtns', 'Straighten');
  t.strokeWorld(wobble([[0.02, 3.03], [3.96, 2.97]], 0.05, 30)); t.clickText('#fitBtns', 'Straighten');
  t.click('#tools button[data-mode="support"]'); t.click('[data-sup="clamp"]'); t.tapWorld([0, 0]);
  t.click('#tools button[data-mode="load"]'); t.click('[data-kind="point"]'); t.click('[data-dir="down"]'); t.setInput('loadVal', 5); t.tapWorld([4, 3]); t.tapWorld([0, 3]);
  ok(t.S().ploads.length === 2, 'O sketch: two point loads', JSON.stringify(t.S().ploads));
  t.click('#tools button[data-mode="erase"]'); t.click('[data-ew="box"]'); t.drag(t.w2s([-0.5, 2.5]), t.w2s([4.5, 3.5]));
  ok(t.text('bRm') === 'Remove 2 loads', 'O sketch: the box takes both loads', t.text('bRm'));
  t.png('out/45-erase-sketch.png');
  t.click('#bRm');
  ok(t.S().ploads.length === 0 && t.S().supports.length === 1 && t.S().prims.length === 2, 'O sketch: loads gone, clamp and members stay');
  ok(t.errors.length === 0, 'O sketch: no errors', t.errors);
  t.close();
  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('TEST CRASH', e); process.exit(2); });
