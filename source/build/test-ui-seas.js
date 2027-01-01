// Checks the two insides of the 3D floater w/ internal and its seas on the page: what opens first, the choices in Parameters, the one mesh Reinforced has, the
// largest stresses of each sea against those worked out beforehand, the words beside them, and that a saved choice comes back.
// Run with NODE_PATH set to a folder that holds jsdom and @napi-rs/canvas, after build.js.
'use strict';
const H = require('./harnessS.js');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
async function until(f) { for (let i = 0; i < 3000; i++) { if (f()) return true; await new Promise((r) => setTimeout(r, 20)); } return false; }
const KEY = 'femmobile3s.v1', open = async (id, st) => { const t = H.open(Object.assign({ hash: '#' + id }, st ? { storage: { [KEY]: JSON.stringify(Object.assign({ v: 1, ov: 3 }, st)) } } : {})); await t.wait(10); t.frame(); return t; };
const solve = async (t) => { t.api().solve(); await until(() => !!t.ui().result && !t.api().busy()); t.frame(); return t.ui().result; };
const toast = (t) => { const e = t.doc.getElementById('toastS'); return e.hidden ? '' : e.textContent; }, choose = (t, q) => t.click('#partsS [data-po="' + q + '"]'), shown = (t, q) => !!t.doc.querySelector('#partsS [data-po="' + q + '"]');
const near = (a, b, r) => Math.abs(a - b) <= r * b, top = (t) => t.win.FEMSX.barTop(t.ex(), t.ui().result) / 1e6, on = (t) => Array.from(t.doc.querySelectorAll('#partsS .on')).map((b) => b.getAttribute('data-po')).join();
const settled = async (t) => { await until(() => !!t.ui().result && !t.api().busy()); t.frame(); };
(async () => {
  let t = await open('inside');
  ok(t.ex().opt.design === 'drawn' && t.ex().opt.load === 'own' && t.S().level === 1 && t.cfg().loads.length === 1 && !t.cfg().g && !t.ex().sea && t.errors.length === 0, 'it opens as drawn, with the push it had', JSON.stringify(t.ex().opt));
  t.click('#bSParams'); await t.wait(5); ok(on(t) === 'design:drawn,load:own,walls:plates', 'the three choices', on(t));
  choose(t, 'walls:cells'); ok(t.ex().opt.walls === 'cells', 'cells as before'); choose(t, 'design:strong');
  ok(t.ex().opt.walls === 'plates' && !shown(t, 'walls:cells') && t.S().level === 2 && /Fine/.test(toast(t)), 'Reinforced goes to Fine, as shells, and says so', toast(t) + t.S().level);
  ok(t.cfg().loads.length === 1 && t.ex().mats.every((m) => m.fixed) && !/thickness/.test(t.text('matS')) && /4,892 t/.test(t.text('exSSub')) && !/undefined|NaN/.test(t.text('exSSub')), 'with the push, its own plates and its own words', t.text('exSSub').slice(0, 200));
  t.click('[data-lv="0"]'); ok(t.S().level === 2 && /Fine mesh alone/.test(toast(t)), 'the other meshes are refused with the reason', toast(t));
  let r = await solve(t); ok(r.checks.length === 2 && r.checks.every((c) => Math.abs(c.diff) < 0.02), 'its push drifts and tilts it as its springs say', r.checks.map((c) => c.diff).join());
  t.click('#tSGrav'); t.cfg().loads = []; r = await solve(t); ok(near(top(t), 117, 0.01) && near(r.maxVm / 1e6, 126, 0.01), 'under its weight 117 MPa in the stiffeners and 126 in the plates', top(t) + ' ' + r.maxVm / 1e6);
  const E = t.win.FLOATWAVES.CASES, want = { rated: 'rated wind, 8.5 m', strong: 'strong wind, 9.8 m', storm: '50-year storm, 10.7 m' };
  for (const d of ['strong', 'drawn']) {
    if (d === 'drawn') { choose(t, 'design:drawn'); await settled(t); }
    for (const s of ['rated', 'strong', 'storm', 'regular']) {
      choose(t, 'load:' + s); await settled(t); r = t.ui().result; const q = E[d + ' ' + s], name = d + ' ' + s;
      ok(t.S().level === 2 && near(top(t), q.stiff, 0.011) && near(r.maxVm / 1e6, q.plate, 0.003), name + ': the largest stresses worked out beforehand', [top(t), q.stiff, r.maxVm / 1e6, q.plate].join(' '));
      ok(/worked out beforehand, with the movement of the hull\. NREL wave loads/.test(t.text('exSEls')), name + ': the way to its theory', t.text('exSEls').slice(-160)); ok(!!t.cfg().g === (s !== 'regular') && t.cfg().loads.length === 0 && t.doc.getElementById('waterS').hidden && !shown(t, 'walls:cells'), name + ': its weight, no push, no other draft, no cells');
      if (s !== 'regular') ok(/^Stiffeners [\d,]+ MPa, plates \d+ MPa, yield 355 MPa$/.test(t.text('resSMax')) && t.ex().sub.indexOf('NREL wave load: ' + want[s]) > 0, name + ': the line with the limit', t.text('resSMax') + ' | ' + t.ex().sub);
      t.click('#bSDetails'); const b = t.text('detSBody'); ok(!/NaN|undefined|Infinity|textbook value to compare with\./.test(b) && /concepts and not checked designs/.test(b) && (s === 'regular' || (d === 'strong' ? /Storm, plated structure \(1\.11\)320 MPabelow[\s\S]*Working conditions, plated structure \(1\.43\)248 MPaabove/ : /Yield strength of AH36355 MPaabove/).test(b)), name + ': Details', b.slice(0, 500)); t.click('#detailsS [data-xs]');
      t.click('[data-ms="load"]'); t.texts.length = 0; t.frame(); ok(t.texts.some((x) => x.indexOf(s === 'regular' ? 'Regular wave, 1 m' : 'NREL wave load') >= 0), name + ': named on the picture'); await solve(t); t.click('#bSParams');
    }
  }
  choose(t, 'load:rated'); await settled(t); t.click('[data-lv="1"]'); await settled(t); ok(t.S().level === 1 && /yield 355/.test(t.text('resSMax')), 'a sea on the Normal mesh'); t.click('#bSDetails'); ok(/too coarse to judge|two or three stiffeners share/.test(t.text('detSBody')), 'which says that it is coarse'); t.click('#detailsS [data-xs]');
  choose(t, 'load:storm'); await settled(t); t.click('#tSGrav'); r = await solve(t); ok(r && r.ok !== false, 'the sea without weight and still water solves'); t.click('#bSDetails'); ok(/Something was changed here/.test(t.text('detSBody')), 'and is not held against the other'); t.click('#detailsS [data-xs]');
  ok(t.api().modes(6) === true && t.ui().modes.list.length === 6, 'its modes can be found', toast(t)); t.frame();
  const store = {}; for (let i = 0; i < t.win.localStorage.length; i++) { const k = t.win.localStorage.key(i); store[k] = t.win.localStorage.getItem(k); }
  ok(t.errors.length === 0, 'no errors', t.errors.join('|')); t.close();
  const u = H.open({ hash: '#inside', storage: store }); await u.wait(10); u.frame(); ok(u.ex().opt.load === 'storm' && !u.cfg().g && u.errors.length === 0, 'the page comes back with what was chosen', JSON.stringify(u.ex().opt)); u.close();
  t = await open('inside', { level: 0, opt: { inside: { walls: 'cells' } } }); ok(t.ex().opt.walls === 'cells' && t.ex().opt.design === 'drawn' && t.errors.length === 0, 'what an older version saved opens as it was'); t.close();
  t = await open('inside', { level: 0, opt: { inside: { design: 'strong', load: 'rated', walls: 'cells' } } }); ok(t.S().level === 2 && t.ex().opt.walls === 'plates', 'a saved choice that does not go together is put right'); t.close();
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('FAIL the test stopped: ' + (e && e.stack || e)); process.exit(1); });
