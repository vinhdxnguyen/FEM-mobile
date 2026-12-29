// The menu at the top right of every screen. It drops down right below the top bar, which stays in sight, and a second tap on its button closes it. It opens on three buttons, How to use, Add examples and Reference. A tap on one shows that part and hides the others,
// and closing the menu folds all away again. How to use has the steps of the screen it was opened from and the status box with its switch.
// Add examples has only the examples, under their headings, with ML Plate and ML Floater in a section of their own, Machine learning (ML/DL).
// What is in Reference, and the ways to it from the examples, is in test-ui-reference.js.
// usage: NODE_PATH=<folder with jsdom and @napi-rs/canvas>/node_modules node test-ui-menu.js   (after build.js)
'use strict';
const H = require('./harnessS');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
async function until(f, n) { for (let i = 0; i < (n || 800); i++) { if (f()) return true; await new Promise((r) => setTimeout(r, 10)); } return false; }
(async () => {
  let t = H.open({ calm: true }); await t.wait(60);
  const sel = (q) => Array.from(t.doc.querySelectorAll(q)), el = (id) => t.doc.getElementById(id);
  const tabs = () => sel('#menuTabs button'), lit = () => tabs().filter((b) => b.classList.contains('on')).map((b) => b.getAttribute('data-tab')).join();
  const pressed = () => tabs().map((b) => b.getAttribute('aria-pressed')).join();
  const how = () => sel('#menu [data-how]').filter((d) => !d.hidden).map((d) => d.getAttribute('data-how')).join();
  const folded = () => !t.hidden('menu') && t.hidden('menuHow') && t.hidden('menuEx') && t.hidden('menuRef') && lit() === '' && pressed() === 'false,false,false';
  const heads = () => sel('#menuEx > h3').map((h) => h.textContent).join('|');
  const row = (i) => sel('#menuEx > .btnrow')[i] ? Array.from(sel('#menuEx > .btnrow')[i].querySelectorAll('button')).map((b) => b.textContent) : [];

  // ---------- 1. what the menu is made of ----------
  ok(tabs().map((b) => b.textContent).join('|') === 'How to use|Add examples|Reference', 'the menu has three buttons, How to use, Add examples and Reference', tabs().map((b) => b.textContent).join('|'));
  ok(sel('#menu > *').map((e) => e.id || e.className).join() === 'head,menuTabs,menuHow,menuEx,menuRef,rights', 'and under them its three parts and the line of copyright', sel('#menu > *').map((e) => e.id || e.className).join());
  ok(t.hidden('menu') && t.hidden('menuHow') && t.hidden('menuEx') && t.hidden('menuRef'), 'all parts start folded away');
  ok(t.text('rights') === '\u00a9 2026 vinhdxnguyen. All rights reserved.' && !t.hidden('rights'), 'the line of copyright, whichever part is open', t.text('rights'));

  // ---------- 2. How to use ----------
  t.click('#bMenu'); ok(folded() && !t.hidden('backdrop'), 'the menu opens on its three buttons alone');
  t.click('#menuTabs [data-tab="how"]');
  ok(!t.hidden('menuHow') && t.hidden('menuEx') && t.hidden('menuRef') && lit() === 'how' && pressed() === 'true,false,false', 'How to use shows its part and lights its button', lit() + ' ' + pressed());
  ok(how() === '2d' && /Draw/.test(t.doc.querySelector('#menuHow [data-how="2d"]').textContent), 'with the steps of the 2D sketch', how());
  ok(sel('#menu [data-how]').every((d) => d.parentNode === el('menuHow')) && sel('#menu [data-how]').length === 4, 'the steps of all four screens live in it', sel('#menu [data-how]').length);
  ok(/Status box: time, memory, speed and mesh/.test(t.text('menuHow')) && el('menuHow').contains(el('swMeter')) && el('menuHow').contains(el('mNow')) && /GFLOP/.test(t.text('menuHow')), 'and the status box, with its switch and what its figures mean');
  ok(sel('#menuHow [data-ex], #menuHow [data-exo], #menuHow #b3Ex, #menuHow .btnrow').length === 0 && !/Beams|Plates, shells and solids|Machine learning/.test(t.text('menuHow')), 'it lists no examples');
  { const sw = el('swMeter'), was = sw.checked; sw.checked = !was; sw.dispatchEvent(new t.win.Event('change', { bubbles: true })); ok(t.hidden('mLine') === was, 'the switch of the status box still works from there');
    sw.checked = was; sw.dispatchEvent(new t.win.Event('change', { bubbles: true })); ok(t.hidden('mLine') === !was, 'both ways'); }

  // ---------- 3. Add examples ----------
  t.click('#menuTabs [data-tab="ex"]');
  ok(t.hidden('menuHow') && !t.hidden('menuEx') && t.hidden('menuRef') && lit() === 'ex' && pressed() === 'false,true,false', 'Add examples shows its part and hides the others', lit() + ' ' + pressed());
  ok(heads() === 'Beams|Plates, shells and solids (3D)|Machine learning (ML/DL)', 'three sections of examples, the last for machine learning', heads());
  ok(sel('#menuEx > *').every((e) => e.tagName === 'H3' || e.classList.contains('btnrow')) && sel('#menuEx > *').length === 6 && sel('#menuEx p, #menuEx ol, #menuEx ul, #menuEx label, #menuEx input').length === 0, 'it holds the lists of examples and no text', sel('#menuEx > *').map((e) => e.tagName).join());
  ok(row(0).join('|') === t.doc.getElementById('b3Ex').textContent + '|Cantilever|Portal frame|Ring|Pile in waves', 'Beams has the floater of beams and the four sketches', row(0).join('|'));
  ok(row(1).length === 16 && row(1).indexOf('ML Plate') < 0 && row(1).indexOf('Square plate') >= 0, 'Plates, shells and solids has its sixteen, without those of Machine learning', row(1).join('|'));
  ok(row(2).join('|') === 'ML Plate|ML Floater' && sel('#menuEx > .btnrow')[2].querySelector('button').getAttribute('data-exo') === 'mlplate', 'Machine learning has ML Plate and ML Floater', row(2).join('|'));
  ok(sel('#menu [data-ex], #menu #b3Ex, #menu [data-exo]').length === 23 && sel('#menuEx [data-ex], #menuEx #b3Ex, #menuEx [data-exo]').length === 23, 'all twenty-three examples are in this part');
  t.click('#menuTabs [data-tab="ref"]'); ok(t.hidden('menuHow') && t.hidden('menuEx') && !t.hidden('menuRef') && lit() === 'ref' && pressed() === 'false,false,true', 'Reference shows its part and hides the others', lit() + ' ' + pressed());
  t.click('#menuTabs [data-tab="how"]'); ok(!t.hidden('menuHow') && t.hidden('menuEx') && t.hidden('menuRef') && lit() === 'how', 'the buttons switch back and forth');
  t.click('#menu [data-close]'); ok(t.hidden('menu') && t.hidden('backdrop') && t.hidden('menuHow') && t.hidden('menuEx') && lit() === '', 'Done closes the menu and folds all parts away');
  t.click('#bMenu'); ok(folded(), 'so it opens on its three buttons again');
  t.click('#backdrop'); ok(t.hidden('menu') && t.hidden('menuEx') && t.hidden('menuHow'), 'a tap beside it closes it too');

  // ---------- 4. ML Plate, picked from its section ----------
  t.click('#bMenu'); t.click('#menuTabs [data-tab="ex"]'); t.click('#menuEx [data-exo="mlplate"]'); await t.wait(40); t.frame();
  ok(t.ui().on && t.ex().id === 'mlplate' && t.hidden('menu') && t.hidden('backdrop') && t.hidden('menuEx') && lit() === '', 'ML Plate opens from Machine learning, and the menu closes folded');
  ok(await until(() => !el('bMLPredict').disabled) && !t.hidden('bMLPredict'), 'its trained model is read');
  t.click('#bMLPredict'); ok(t.ui().mode === 'result' && t.ui().result && t.ui().result.ml && t.ui().result.maxU > 0, 'and Predict gives its answer', t.ui().result && t.ui().result.maxU);
  ok(await until(() => /^Model against solver/.test(t.text('mlLine'))), 'with the solver beside it', t.text('mlLine'));
  t.click('#bSMenu'); ok(folded(), 'the menu of the plates, shells and solids opens on the three buttons as well');
  t.click('#menuTabs [data-tab="how"]'); ok(how() === 's' && !t.hidden('menuHow') && /Status box/.test(t.text('menuHow')), 'How to use there has the steps of that screen, and the status box', how());
  t.click('#menuTabs [data-tab="ex"]'); ok(sel('#menu .cur').length === 1 && sel('#menu .cur')[0].textContent === 'ML Plate' && sel('#menu .cur')[0].parentNode === sel('#menuEx > .btnrow')[2], 'Add examples marks ML Plate as the present example, in its section');

  // ---------- 5. the floater of beams ----------
  t.click('#menuEx #b3Ex'); await t.wait(60);
  ok(t.win.FEMSketch3D.ui.on && t.hidden('menu') && t.hidden('menuEx') && lit() === '', 'the floater of beams opens from Beams');
  t.click('#model3 [data-x3]'); t.click('#b3Menu'); ok(folded(), 'its menu opens on the three buttons');
  t.click('#menuTabs [data-tab="how"]'); ok(how() === '3d' && !t.hidden('menuHow') && t.hidden('menuEx'), 'How to use there has the steps of the floater', how());
  t.click('#menuTabs [data-tab="ex"]'); ok(sel('#menu .cur').length === 1 && sel('#menu .cur')[0].id === 'b3Ex', 'and Add examples marks the floater');
  t.click('#menuEx [data-ex="portal"]'); await t.wait(40);
  ok(!t.win.FEMSketch3D.ui.on && !t.ui().on && t.win.FEMSketch.state().prims.length > 0 && t.hidden('menu') && t.hidden('menuEx') && lit() === '', 'a sketch picked there goes to the 2D sketch, and the menu closes folded');
  ok(t.errors.length === 0, 'no errors', t.errors.join('\n')); t.close();

  // ---------- 6. its place, right below the top bar, and the bar while it is open ----------
  t = H.open({ calm: true }); await t.wait(60);
  const css = t.doc.querySelector('style').textContent.replace(/\/\*[^]*?\*\//g, ''), rule = (q) => { const m = css.split('}').filter((r) => r.split('{')[0].trim() === q)[0]; return m ? m.split('{')[1] : ''; };
  const wide = () => t.doc.getElementById('bMenu').getAttribute('aria-expanded') + ',' + t.doc.getElementById('b3Menu').getAttribute('aria-expanded') + ',' + t.doc.getElementById('bSMenu').getAttribute('aria-expanded');
  ok(/height:var\(--bar\)/.test(rule('#top')) && /(^|;)top:var\(--bar\)/.test(rule('#menu')) && /bottom:auto/.test(rule('#menu')), 'the menu hangs from the lower edge of the top bar', rule('#menu'));
  ok(/max-height:calc\(100% - var\(--bar\) - \d+px - env\(safe-area-inset-bottom,0px\)\)/.test(rule('#menu')) && /overflow:auto/.test(rule('.sheet')), 'a long part scrolls inside it and ends above the bar of the phone');
  ok(rule('#menu:not([hidden])~#backdrop') === 'top:var(--bar)' && t.doc.querySelector('#menu ~ #backdrop'), 'the cloth behind it starts under the top bar, which stays in sight');
  ok(/bottom:0/.test(rule('.sheet')) && ['params2', 'details', 'model3', 'details3', 'modelS', 'detailsS'].every((id) => t.doc.getElementById(id).classList.contains('sheet') && !/top:|bottom:/.test(rule('#' + id))), 'Parameters and Details stay at the bottom');
  const twice = (btn, i, name) => {
    const want = ['false', 'false', 'false']; want[i] = 'true';
    t.click(btn); ok(!t.hidden('menu') && !t.hidden('backdrop') && t.hidden('menuEx') && wide() === want.join(), name + ': the button opens the menu and says so', wide());
    t.click(btn); ok(t.hidden('menu') && t.hidden('backdrop') && wide() === 'false,false,false', name + ': a second tap closes it', wide());
    t.click(btn); t.click('#menuTabs [data-tab="ref"]'); t.click(btn + ' svg'); ok(t.hidden('menu') && t.hidden('menuRef') && t.hidden('backdrop'), name + ': and folds away the part that was open');
    t.click(btn); ok(!t.hidden('menu') && t.hidden('menuRef'), name + ': a third opens it on its three buttons'); t.click('#menu [data-close]'); ok(t.hidden('menu') && wide() === 'false,false,false', name + ': Done closes it as before');
    t.click(btn); t.click('#backdrop'); ok(t.hidden('menu') && wide() === 'false,false,false', name + ': and so does a tap beside it');
  };
  const n2 = () => t.win.FEMSketch.state().prims.length;
  t.click('#bMenu'); t.click('#menuEx [data-ex="portal"]'); await t.wait(20); twice('#bMenu', 0, '2D sketch');
  { const n = n2(); ok(n > 0 && !el('bUndo').disabled, 'an example is on the sketch'); t.click('#bMenu'); t.click('#bUndo'); ok(t.hidden('menu') && n2() === n, 'with the menu open, a tap on Undo closes the menu and undoes nothing', n2()); t.click('#bUndo'); ok(n2() !== n, 'the next one undoes', n2()); }
  t.click('#bMenu'); t.click('#menuEx [data-exo="plate"]'); await t.wait(40); twice('#bSMenu', 2, 'plates, shells and solids');
  t.click('#bSMenu'); t.click('#pl2'); ok(t.hidden('menu') && t.hidden('backdrop') && t.ui().on, 'a tap on the way back to the sketch only closes the menu'); t.click('#pl2'); ok(!t.ui().on, 'the next one goes back');
  t.click('#bMenu'); t.click('#menuEx #b3Ex'); await t.wait(60); t.click('#model3 [data-x3]'); twice('#b3Menu', 1, 'floater of beams');
  t.click('#b3Menu'); t.click('#pl2'); ok(t.hidden('menu') && t.win.FEMSketch3D.ui.on, 'the same on the floater');
  t.click('#b3Params'); ok(!t.hidden('model3') && t.hidden('menu') && wide() === 'false,false,false', 'Parameters opens by itself'); el('model3').querySelector('[data-ref="tim"]').click(); ok(t.hidden('model3') && !t.hidden('menuRef') && wide() === 'false,true,false', 'a theory there opens in the menu', wide());
  t.click('#refBack'); ok(!t.hidden('model3') && t.hidden('menu') && !t.hidden('backdrop') && wide() === 'false,false,false', 'and leads back to Parameters', wide());
  el('model3').querySelector('[data-ref="tim"]').click(); t.click('#b3Menu'); ok(t.hidden('model3') && t.hidden('menu') && t.hidden('backdrop') && !el('refBack'), 'from there the menu button closes it all');
  ok(t.errors.length === 0, 'no errors', t.errors.join('\n')); t.close();

  // ---------- 7. the page saved to the home screen has the same menu ----------
  const path = require('path');
  t = H.open({ calm: true, file: path.join(__dirname, 'dist', 'pwa', 'index.html') }); await t.wait(60);
  t.click('#bMenu'); ok(folded(), 'the saved app opens its menu on the three buttons');
  t.click('#menuTabs [data-tab="ex"]'); ok(heads() === 'Beams|Plates, shells and solids (3D)|Machine learning (ML/DL)' && row(2).join('|') === 'ML Plate|ML Floater' && !t.hidden('menuEx') && t.hidden('menuHow'), 'with the same sections', heads());
  ok(t.errors.length === 0, 'and no errors', t.errors.join('\n')); t.close();

  console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
