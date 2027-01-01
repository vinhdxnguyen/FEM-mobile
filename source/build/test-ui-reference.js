// Reference, the third part of the menu, and the ways to it: on the 2D sketch, on the floater of beams and on the plates, shells and solids.
// Every example says under Parameters what its parts are worked out in, and a tap on a theory there opens its entry, with a way back to where the tap was.
// What the entries say is held against the code in test-reference.js.
// usage: NODE_PATH=<folder with jsdom and @napi-rs/canvas>/node_modules node test-ui-reference.js   (after build.js)
'use strict';
const fs = require('fs'), path = require('path'), H = require('./harnessS');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
async function until(f, n) { for (let i = 0; i < (n || 800); i++) { if (f()) return true; await new Promise((r) => setTimeout(r, 10)); } return false; }
const ENTRIES = require('./reference.js').make(fs.readFileSync(path.join(__dirname, '..', 'src', 'reference.txt'), 'utf8')).entries;
(async () => {
  let t = H.open({ calm: true }); await t.wait(60);
  let el = (id) => t.doc.getElementById(id), sel = (q) => Array.from(t.doc.querySelectorAll(q));
  const openOnes = () => sel('#refList details[open]').map((d) => d.id.slice(4)).join(), tab = () => sel('#menuTabs .on').map((b) => b.getAttribute('data-tab')).join();
  const lines = (id) => Array.from(el(id).querySelectorAll('.els li')).map((l) => l.textContent), refs = (id) => Array.from(el(id).querySelectorAll('.els [data-ref]')).map((b) => b.getAttribute('data-ref'));
  /* taps the n-th theory in a sheet, looks at the entry, and goes back */
  function there(sheet, id, back, name) {
    const s = el(sheet), b = s.querySelector('[data-ref="' + id + '"]'); if (!b) { ok(false, name + ': has a way to ' + id); return; }
    s.scrollTop = 77; b.click();
    ok(t.hidden(sheet) && !t.hidden('menu') && !t.hidden('menuRef') && !t.hidden('backdrop') && tab() === 'ref' && openOnes() === id, name + ': a tap opens ' + id + ' in Reference', [t.hidden(sheet), t.hidden('menu'), tab(), openOnes()].join());
    const c = el('refBack'); ok(c && c.textContent === '\u2039 Back to ' + back && c.closest('details').id === 'ref-' + id, name + ': with a way back', c && c.textContent);
    if (c) c.click(); ok(!t.hidden(sheet) && s.scrollTop === 77 && t.hidden('menu') && !t.hidden('backdrop') && !el('refBack') && tab() === '', name + ': which leads to the same place', [t.hidden(sheet), s.scrollTop, t.hidden('menu')].join());
  }

  // ---------- 1. Reference from the menu ----------
  ok(el('refList').childNodes.length === 0, 'Reference is not laid out before it is asked for');
  t.click('#bMenu'); t.click('#menuTabs [data-tab="ref"]');
  ok(sel('#refList details').map((d) => d.id.slice(4)).join() === ENTRIES.map((e) => e.id).join(), 'it lists every entry', sel('#refList details').length);
  ok(sel('#refList h3').map((h) => h.textContent).join('|') === Array.from(new Set(ENTRIES.map((e) => e.group))).join('|'), 'under their groups', sel('#refList h3').map((h) => h.textContent).join('|'));
  ok(openOnes() === '' && !el('refBack') && t.hidden('refNote'), 'all folded, with no way back, since no example sent for it');
  ok(/Euler-Bernoulli/.test(el('ref-eb').textContent) && el('ref-eb').querySelectorAll('.eq [role="math"]').length === 6 && sel('#refList [role="math"]').every((m) => m.getAttribute('aria-label')), 'the formulas are there, each with its words for a screen reader');
  el('ref-tim').open = true; el('ref-tim').querySelector('[data-ref="sect"]').click(); ok(openOnes() === 'sect' && !el('refBack') && !t.hidden('menuRef'), 'a link between entries opens the other one and folds the first', openOnes());
  t.click('#menu [data-close]'); ok(t.hidden('menu') && t.hidden('menuRef'), 'Done closes it');

  // ---------- 2. the 2D sketch ----------
  t.click('#bParams'); ok(lines('ex2').length === 1 && refs('ex2').join() === 'eb' && !el('ex2').querySelector('p'), 'an empty sketch says what its members are worked out in', lines('ex2').join('|')); t.click('#params2 [data-close]');
  for (const q of [['cantilever', 'Cantilever', 'eb'], ['portal', 'Portal frame', 'eb'], ['ring', 'Ring', 'eb'], ['pile', 'Pile in waves', 'eb,morison,airy']]) {
    t.click('#bMenu'); t.click('#menuEx [data-ex="' + q[0] + '"]'); t.click('#bParams');
    ok(el('ex2').querySelector('h3').textContent === q[1] && el('ex2').querySelector('p').textContent.length > 40, q[1] + ': Parameters says what it is', t.text('ex2'));
    ok(refs('ex2').join() === q[2] && /beam elements with two nodes/.test(lines('ex2')[0]), q[1] + ': and what it is worked out in', refs('ex2').join());
    if (q[0] === 'cantilever' || q[0] === 'pile') there('params2', q[2].split(',').pop(), 'Parameters', q[1]);
    t.click('#params2 [data-close]');
  }
  { const S = t.win.FEMSketch.state(); S.prims[0].pts[1][1] = 28; t.click('#bParams'); ok(!el('ex2').querySelector('p') && refs('ex2')[0] === 'eb', 'once its line is changed it is no longer called the example, and the elements stay', t.text('ex2')); S.prims[0].pts[1][1] = 30;
    t.win.FEMSketch.cfg.sea.H = 5; t.click('#bParams'); ok(!el('ex2').querySelector('p') && refs('ex2').join() === 'eb,morison,airy', 'and so with another wave, since the text names the wave', t.text('ex2')); t.win.FEMSketch.cfg.sea.H = 4; t.click('#bParams'); ok(!!el('ex2').querySelector('p'), 'and back'); t.click('#params2 [data-close]'); }
  t.click('#bSolve'); ok(await until(() => t.win.FEMSketch.ui.result), 'the pile solves'); t.click('#bDetails'); ok(refs('details').join() === 'eb,morison,airy', 'Details of a result has the same lines', refs('details').join()); there('details', 'morison', 'Details', 'the pile'); t.click('#details [data-close]');

  // ---------- 3. the floater of beams ----------
  t.click('#bMenu'); t.click('#menuEx #b3Ex'); await t.wait(60);
  ok(refs('model3').filter((r, i, a) => a.indexOf(r) === i).join() === 'tim,link,float', 'the floater: Timoshenko beams, rigid arms, and springs to the ground', refs('model3').join());
  ok(/^Columns and pontoons: beam elements with two nodes, that stretch, bend, shear and twist\. Timoshenko beam$/.test(lines('m3Els')[0]), 'pontoons are said to be beams, with their theory', lines('m3Els')[0]);
  there('model3', 'tim', 'Parameters', 'the floater');
  for (const q of [['bar', 'bar', /^Struts: bars with pinned ends/], ['off', '', /^Struts: left out/], ['beam', 'tim', /^Struts: Timoshenko beam$/]]) { const k = el('sel3Strut'); k.value = q[0]; k.dispatchEvent(new t.win.Event('change', { bubbles: true })); await t.wait(10); const l = lines('m3Els').filter((x) => /^Struts/.test(x))[0]; ok(q[2].test(l) && (refs('m3Els').indexOf('bar') >= 0) === (q[1] === 'bar'), 'the floater: struts as ' + q[0], l); }
  { const k = el('sw3Rigid'); k.checked = false; k.dispatchEvent(new t.win.Event('change', { bubbles: true })); await t.wait(10); ok(refs('m3Els').indexOf('link') < 0, 'the floater: no rigid arms once Rigid joints is off', refs('m3Els').join()); k.checked = true; k.dispatchEvent(new t.win.Event('change', { bubbles: true })); await t.wait(10); ok(refs('m3Els').indexOf('link') >= 0, 'and back'); }
  t.click('#model3 [data-x3]');

  // ---------- 4. plates, shells and solids ----------
  await t.wait(20); const LIST = t.win.FEMSX.LIST;
  for (const it of LIST) {
    t.click(t.win.FEMSketch3D.ui.on ? '#b3Menu' : '#bSMenu'); t.click('#menuTabs [data-tab="ex"]'); t.doc.querySelector('#menuEx [data-exo="' + it.id + '"]').click(); await t.wait(it.mesher ? 150 : 10); t.click('#bSParams');
    const want = [].concat(...t.win.FEMSX.elements(t.ex()).map((q) => q.refs));
    ok(!t.hidden('modelS') && t.text('exSSub').length > 60 && refs('exSEls').join() === want.join() && want.length > 0, it.title + ': Parameters says what its parts are worked out in', refs('exSEls').join());
    ok(lines('exSEls').every((l) => /^[A-Z][^:]+: ./.test(l)), it.title + ': each line names the part first', lines('exSEls').join('|'));
    if (it.opts && it.id !== 'turbine') { const seen = [t.text('exSEls')], keys = it.opts.filter((q) => it.id === 'inside' ? q.key === 'walls' : !q.drawn && !q.opened)[0]; for (const c of keys.choices.slice(1)) { const b = t.doc.querySelector('#partsS [data-pv="' + c[0] + '"]') || sel('#partsS button').filter((x) => x.textContent === c[1])[0]; b.click(); await t.wait(it.mesher ? 150 : 10); if (t.hidden('modelS')) t.click('#bSParams'); seen.push(t.text('exSEls')); } ok(new Set(seen).size === seen.length, it.title + ': the lines follow the choice under Parts', seen.join(' || ')); }
    t.click('#modelS [data-xs]');
  }
  t.click('#bSMenu'); t.click('#menuTabs [data-tab="ex"]'); t.click('#menuEx [data-exo="plate"]'); await t.wait(10); t.click('#bSParams'); there('modelS', 'shell', 'Parameters', 'Square plate'); t.click('#modelS [data-xs]');
  t.click('#bSSolve'); ok(await until(() => t.ui().result), 'the plate solves'); t.click('#bSDetails'); ok(refs('detailsS').join() === 'shell' && el('detailsS').querySelector('[data-ref="kplate"]'), 'Details leads to the theory of the check and to the element', refs('detailsS').join());
  there('detailsS', 'kplate', 'Details', 'Square plate');
  el('detailsS').querySelector('[data-ref="kplate"]').click(); t.click('#menuTabs [data-tab="ex"]'); t.click('#menuTabs [data-tab="ref"]'); t.click('#menu [data-close]'); ok(t.hidden('menu') && t.hidden('detailsS') && !el('refBack') && t.hidden('backdrop'), 'Done there closes everything, with no way back left behind');
  t.click('#bSMenu'); t.click('#menuTabs [data-tab="ref"]'); ok(!el('refBack'), 'and the next look at Reference starts afresh'); t.click('#backdrop');
  ok(sel('[data-ref]').every((b) => el('ref-' + b.getAttribute('data-ref'))), 'every way on the page leads to an entry'); ok(Object.keys(t.win.FEMRef.names).every((k) => el('ref-' + k)), 'and so does every name the lines use');
  ok(t.errors.length === 0, 'no errors', t.errors.join('\n')); t.close();

  // ---------- 5. the page as it is published: Reference is a file beside it ----------
  const pwa = path.join(__dirname, 'dist', 'pwa'); let asked = [], down = false;
  const net = (w) => { w.fetch = (u) => { asked.push(String(u)); return down ? Promise.reject(new Error('offline')) : Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(fs.readFileSync(path.join(pwa, String(u)), 'utf8')), json: () => Promise.resolve(JSON.parse(fs.readFileSync(path.join(pwa, String(u)), 'utf8'))) }); }; };
  t = H.open({ calm: true, file: path.join(pwa, 'index.html'), before: net }); await t.wait(60);
  ok(!el('refText') && asked.indexOf('reference.html') < 0, 'the published page does not carry it, and does not ask for it before it is wanted', asked.join());
  t.click('#bMenu'); t.click('#menuTabs [data-tab="ref"]'); ok(!t.hidden('refNote'), 'it says that it is being opened'); ok(await until(() => sel('#refList details').length === ENTRIES.length) && t.hidden('refNote'), 'and then it is there'); t.click('#menuTabs [data-tab="how"]'); t.click('#menuTabs [data-tab="ref"]'); ok(asked.filter((u) => u === 'reference.html').length === 1, 'read once'); t.click('#menu [data-close]');
  ok(t.errors.length === 0, 'no errors', t.errors.join('\n')); t.close();
  t = H.open({ calm: true, file: path.join(pwa, 'index.html'), before: net }); await t.wait(60); t.click('#bParams'); el('ex2').querySelector('[data-ref="eb"]').click(); ok(await until(() => openOnes() === 'eb') && el('refBack'), 'a tap on a theory before it is read opens the entry once it is there', openOnes()); t.close();
  down = true; t = H.open({ calm: true, file: path.join(pwa, 'index.html'), before: net }); await t.wait(60); t.click('#bMenu'); t.click('#menuTabs [data-tab="ref"]'); ok(await until(() => /could not be read/.test(t.text('refNote'))) && !t.hidden('refNote'), 'without a connection and without a saved copy it says so', t.text('refNote'));
  down = false; t.click('#menuTabs [data-tab="how"]'); t.click('#menuTabs [data-tab="ref"]'); ok(await until(() => sel('#refList details').length === ENTRIES.length) && t.hidden('refNote'), 'and it is read at the next try'); t.close();
  ok(/'reference\.html'/.test(fs.readFileSync(path.join(pwa, 'sw.js'), 'utf8').replace(/"/g, "'")), 'the offline copy keeps it');

  console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
