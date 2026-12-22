// The strip that hides and shows the controls under the drawing: on the 2D screen, the floater and the plates, shells and solids,
// kept for the next visit, with the canvas taking the new room at once and the view staying where it was.
// Hidden controls keep one thing: the list that picks what the colours show after a solve, or the stepper of a mode.
// usage: NODE_PATH=<folder with jsdom and @napi-rs/canvas>/node_modules node test-ui-panel.js
const H2 = require('./harness'), HS = require('./harnessS'), H3 = require('./harness3d');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
const KEY = 'femmobile.controls', W = 390, H = 560, TOP = 52, PANEL = 150;
// jsdom does no layout: the stage is given the panel's height when the controls are hidden, as the flex column does in a browser
function layout(t, ids) {
  t.win.Element.prototype.getBoundingClientRect = function () {
    const h = H + (t.doc.getElementById('app').classList.contains('noopts') ? PANEL : 0);
    if (ids.indexOf(this.id) >= 0) return { left: 0, top: TOP, right: W, bottom: TOP + h, width: W, height: h, x: 0, y: TOP };
    return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 };
  };
}
// shown: neither the element nor anything round it is taken out by the styles
const shown = (t, id) => { for (let e = t.doc.getElementById(id); e && e.nodeType === 1; e = e.parentNode) if (t.win.getComputedStyle(e).display === 'none') return false; return true; };
const bar = (t) => t.doc.getElementById('bOpts');
function change(t, id, v) { const s = t.doc.getElementById(id); s.value = v; s.dispatchEvent(new t.win.Event('change', { bubbles: true })); }

(async () => {
  /* ---------- 2D ---------- */
  let t = H2.open(); await t.wait(100); layout(t, ['stage', 'cv']);
  const app = t.doc.getElementById('app'), cv = t.doc.getElementById('cv');
  ok(bar(t) && bar(t).previousElementSibling.id === 'meter' && bar(t).previousElementSibling.previousElementSibling.id === 'stage' && bar(t).nextElementSibling.id === 'opts', 'the strip sits between the drawing, with the status box under it, and the controls');
  ok(!app.classList.contains('noopts') && bar(t).textContent.trim() === 'Hide controls' && bar(t).getAttribute('aria-expanded') === 'true', 'a first visit shows the controls');
  ok(shown(t, 'opts') && shown(t, 'oDraw') && shown(t, 'tools'), '2D the controls and the tools show');
  t.click('#bOpts'); ok(!shown(t, 'oDraw') && !shown(t, 'tSnap') && shown(t, 'tools') && shown(t, 'bOpts'), '2D while drawing, hidden controls leave only the strip and the tools'); t.click('#bOpts');
  ok(shown(t, 'oDraw') && t.win.localStorage.getItem(KEY) === '1', '2D and they come back');
  t.api().example('cantilever'); t.click('#bSolve'); await t.wait(900); t.ui().anim = 1;
  const v0 = Object.assign({}, t.view()), h0 = cv.height, field0 = t.doc.getElementById('resField').value;
  let resizes = 0; t.win.addEventListener('resize', () => resizes++);
  t.click('#bOpts');
  ok(app.classList.contains('noopts') && bar(t).textContent.trim() === 'Show controls' && bar(t).getAttribute('aria-expanded') === 'false', 'a tap hides the controls and the strip offers them back');
  ok(shown(t, 'tools') && shown(t, 'bOpts') && shown(t, 'resField') && !shown(t, 'resMax') && !shown(t, 'bReplay') && !shown(t, 'bDetails') && !shown(t, 'bScaleUp'), '2D a result keeps the list that picks it, and nothing else of the controls');
  change(t, 'resField', 'vm'); ok(t.ui().mode === 'result' && app.classList.contains('noopts') && t.doc.getElementById('resField').value === 'vm', '2D the list still switches the result with the controls hidden'); change(t, 'resField', field0);
  t.click('#bModes'); await t.wait(1200);
  ok(t.ui().mode === 'modes' && shown(t, 'modeLab') && shown(t, 'bModeNext') && shown(t, 'modeFreq') && !shown(t, 'bPlay') && !shown(t, 'bModeList') && !shown(t, 'bAmpUp') && !shown(t, 'resField'), '2D a mode keeps its stepper and frequency');
  const m0 = t.ui().mi; t.click('#bModeNext'); ok(t.ui().mi === m0 + 1, '2D and the stepper still steps');
  t.click('#bSolve'); await t.wait(900); t.ui().anim = 1; change(t, 'resField', field0);
  ok(t.win.localStorage.getItem(KEY) === '0', 'the choice is kept', t.win.localStorage.getItem(KEY));
  ok(resizes >= 1 && cv.height === (H + PANEL) * 2 && cv.height > h0, '2D the canvas takes the new room at once', cv.height + ' from ' + h0);
  ok(t.view().s === v0.s && t.view().ox === v0.ox && t.view().oy === v0.oy, '2D the drawing stays where it was, at the same size', JSON.stringify(t.view()));
  ok(t.ui().mode === 'result' && !!t.ui().result && t.doc.getElementById('resField').value === field0, '2D the result stays up');
  t.click('#bOpts');
  ok(!app.classList.contains('noopts') && shown(t, 'bReplay') && shown(t, 'resMax') && bar(t).textContent.trim() === 'Hide controls' && t.win.localStorage.getItem(KEY) === '1', 'a second tap brings the controls back');
  ok(cv.height === h0 && t.view().s === v0.s && t.view().ox === v0.ox && t.view().oy === v0.oy, '2D back to the first size with the same view');
  ok(!t.errors.length, '2D no errors', t.errors.join('\n')); t.close();

  /* ---------- the next visit ---------- */
  t = H2.open({ storage: { [KEY]: '0' } }); await t.wait(100);
  ok(t.doc.getElementById('app').classList.contains('noopts') && bar(t).textContent.trim() === 'Show controls' && !shown(t, 'oDraw'), 'hidden controls are still hidden on the next visit');
  t.click('[data-mode="load"]'); ok(t.doc.getElementById('app').classList.contains('noopts') && t.ui().mode === 'load' && !shown(t, 'oLoad') && !shown(t, 'loadVal'), 'the tools still switch with the controls hidden');
  ok(!t.errors.length, 'next visit no errors', t.errors.join('\n')); t.close();
  t = H2.open({ storage: { [KEY]: 'x' } }); await t.wait(100);
  ok(!t.doc.getElementById('app').classList.contains('noopts'), 'an unknown saved value shows the controls'); t.close();
  // storage switched off (private browsing on some phones): the strip still works, nothing is kept
  t = H2.open({ before(w) { const p = w.Storage.prototype; p.getItem = p.setItem = () => { throw new Error('off'); }; } }); await t.wait(100);
  t.click('#bOpts'); ok(t.doc.getElementById('app').classList.contains('noopts') && !t.errors.length, 'works with storage off', t.errors.join('\n')); t.close();
  // a box being typed in is let go when the controls hide, so the keyboard does not stay up over nothing
  t = H2.open(); await t.wait(100); t.click('[data-mode="load"]'); t.doc.getElementById('loadVal').focus();
  ok(t.doc.activeElement.id === 'loadVal', 'the load box has the focus'); t.click('#bOpts'); ok(t.doc.activeElement.id !== 'loadVal', 'hiding the controls lets go of it'); t.close();

  /* ---------- the floater ---------- */
  let f = H3.open(); await f.wait(100); f.api().open(); await f.wait(100); layout(f, ['stage', 'cv', 'cv3']);
  ok(shown(f, 'o3View') && shown(f, 'tools3') && !shown(f, 'opts') && shown(f, 'bOpts'), 'floater its own controls show under the strip');
  const c3 = f.doc.getElementById('cv3'), hc = c3.height, zoomed = () => { const c = f.cam(); c.auto = false; return c; };
  const c0 = Object.assign({}, zoomed());   // a view set by hand keeps its size and its centre
  f.click('#bOpts');
  ok(!shown(f, 'o3View') && shown(f, 'tools3') && !shown(f, 'opts'), 'floater the strip hides its controls');
  ok(c3.height > hc, 'floater the canvas takes the new room', c3.height + ' from ' + hc);
  const c1 = f.cam(), zk = Object.keys(c0).filter((k) => typeof c0[k] === 'number' && k !== 'ox' && k !== 'oy');
  ok(zk.every((k) => c1[k] === c0[k]) && Math.abs(c1.oy - c0.oy - PANEL / 2) < 1e-9 && c1.ox === c0.ox, 'floater a view set by hand keeps its size and stays centred', JSON.stringify([c0, c1]));
  f.click('#bOpts'); ok(shown(f, 'o3View') && c3.height === hc && Math.abs(f.cam().oy - c0.oy) < 1e-9, 'floater back again');
  f.click('#b3Solve'); await f.wait(1500); f.click('#bOpts');
  ok(f.ui().mode === 'result' && shown(f, 'res3Field') && !shown(f, 'res3Max') && !shown(f, 't3Elastic') && !shown(f, 'b3Replay') && !shown(f, 'b3Details') && !shown(f, 'b3ScaleUp'), 'floater a result keeps the list that picks it');
  change(f, 'res3Field', 'vm'); await f.wait(50); ok(f.ui().field === 'vm' && f.ui().mode === 'result', 'floater the list still switches the result', f.ui().field);
  f.click('#b3Modes'); await f.wait(2200);
  ok(f.ui().mode === 'modes' && shown(f, 'res3Mode') && shown(f, 'b3ModeNext') && /^Mode 1 of \d+: /.test(f.doc.getElementById('res3Mode').textContent) && !shown(f, 'res3Where') && !shown(f, 'b3AmpUp') && !shown(f, 'res3Field'), 'floater a mode keeps its stepper, with its number and frequency', f.doc.getElementById('res3Mode').textContent);
  f.click('#b3ModeNext'); ok(f.ui().modeIx === 1, 'floater and the stepper still steps');
  ok(!f.errors.length, 'floater no errors', f.errors.join('\n')); f.close();

  /* ---------- plates, shells and solids ---------- */
  let s = HS.open(); await s.wait(100); s.api().open(); await s.wait(300); layout(s, ['stage', 'cv', 'cvS']);
  ok(shown(s, 'optsS') && shown(s, 'toolsS') && !shown(s, 'opts'), 'solids their own controls show under the strip');
  const rowS = () => Array.from(s.doc.querySelectorAll('#optsS > *')).filter((e) => { for (let x = e; x && x.nodeType === 1; x = x.parentNode) if (s.win.getComputedStyle(x).display === 'none') return false; return true; }).map((e) => e.id);
  ok(rowS().length >= 1, 'solids a row of controls shows', rowS().join(' '));
  const cS = s.doc.getElementById('cvS'), hs = cS.height;
  s.click('#bOpts');
  ok(rowS().length === 0 && shown(s, 'toolsS') && cS.height > hs, 'solids the strip hides their controls and the canvas grows', rowS().join(' ') + ' ' + cS.height + ' from ' + hs);
  s.click('#bOpts'); ok(rowS().length >= 1 && cS.height === hs, 'solids back again');
  s.api().solve(); await s.wait(300); s.click('#bOpts');
  ok(s.ui().mode === 'result' && rowS().join() === 'oSResult' && shown(s, 'resSField') && !shown(s, 'resSMax') && !shown(s, 'bSReplay') && !shown(s, 'bSDetails') && !shown(s, 'bSScaleUp'), 'solids a result keeps the list that picks it', rowS().join(' '));
  ok(shown(s, 'faceS') === !s.doc.getElementById('faceS').hidden, 'solids the face of a plate stays beside the list when it applies');
  change(s, 'resSField', 'u'); await s.wait(50); ok(s.S().field === 'u' && s.ui().mode === 'result', 'solids the list still switches the result', s.S().field);
  s.api().modes(); await s.wait(2500);
  ok(s.ui().mode === 'modes' && rowS().join() === 'oSModes' && shown(s, 'resSMode') && shown(s, 'bSModeNext') && /^Mode 1 of \d+: /.test(s.doc.getElementById('resSMode').textContent) && !shown(s, 'bSPlay') && !shown(s, 'bSAmpUp'), 'solids a mode keeps its stepper, with its number and frequency', rowS().join(' ') + ' ' + s.doc.getElementById('resSMode').textContent);
  ok(!s.errors.length, 'solids no errors', s.errors.join('\n')); s.close();

  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
