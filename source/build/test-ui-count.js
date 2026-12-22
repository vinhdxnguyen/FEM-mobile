// The number of vibration modes on the three screens: the list beside Parameters and the one in Parameters, what it does to the modes
// in hand, its range, what is kept for the next visit, and that every example gives as many vibrations as were asked for, whatever holds it.
// usage: NODE_PATH=<folder with jsdom and @napi-rs/canvas>/node_modules node test-ui-count.js
const H2 = require('./harness'), H3 = require('./harness3d'), HS = require('./harnessS'), FW = require('./fake-worker');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
async function until(fn, ms) { const t0 = Date.now(); while (Date.now() - t0 < (ms || 30000)) { if (fn()) return true; await new Promise((r) => setTimeout(r, 4)); } return false; }
const lists = (t, scr) => Array.from(t.doc.querySelectorAll('[data-nm="' + scr + '"]'));
function choose(t, scr, n, k) { const el = lists(t, scr)[k || 0]; el.value = String(n); el.dispatchEvent(new t.win.Event('change', { bubbles: true })); }
const both = (t, scr, n) => lists(t, scr).every((el) => el.value === String(n));
const saved = (t, key) => JSON.parse(t.win.localStorage.getItem(key));
const rising = (L) => L.every((q, i) => q.f > 0 && (!i || q.f >= L[i - 1].f * (1 - 1e-6)));
const ODD = [undefined, null, '', '12', 'ten', 0, 31, -3, 12.5, 1e9, true, [], {}];   // what a saved number may turn out to be

(async () => {
  let t, st, R, L;
  /* ---------- the range, the same everywhere ---------- */
  t = H2.open(); await t.wait(120);
  const C = t.win.FEMCount;
  ok(C.MIN === 1 && C.MAX === 30, 'from 1 to 30');
  for (const [scr, id, sheet] of [['2d', 'oModes', 'params2'], ['3d', 'o3Modes', 'model3'], ['s', 'oSModes', 'modelS']]) {
    const e = lists(t, scr);
    ok(e.length === 2 && t.doc.getElementById(id).contains(e[0]) && t.doc.getElementById(sheet).contains(e[1]), scr + ': one list in the row of Modes and one in Parameters', e.length);
    ok(e.every((el) => el.options.length === 30 && el.options[0].value === '1' && el.options[29].value === '30'), scr + ': 1 to 30 to choose from');
    ok(e[0].options[0].textContent === '1 mode' && e[0].options[29].textContent === '30 modes' && e.every((el) => /modes/.test(el.getAttribute('aria-label'))), scr + ': the choices read as words');
    ok(ODD.every((v) => C.clean(v, scr) === C.START[scr]) && C.clean(1, scr) === 1 && C.clean(30, scr) === 30, scr + ': anything but a whole number from 1 to 30 falls back');
  }

  /* ---------- the 2D sketch ---------- */
  t.click('[data-ex="portal"]'); t.click('#bModes');
  ok(t.ui().modes.modes.length === 20 && both(t, '2d', 20), '2D: twenty until another number is picked');
  t.click('#bModePrev'); ok(t.ui().mi === 19, 'the last of twenty');
  const f20 = t.ui().modes.modes.map((m) => m.f);
  choose(t, '2d', 30); R = t.ui().modes;
  ok(R.modes.length === 30 && R.asked === 30 && R.dropped === 0 && R.converged && rising(R.modes), 'thirty modes of the portal, all settled', R.modes.length);
  ok(f20.every((f, i) => Math.abs(f / R.modes[i].f - 1) < 1e-6), 'the first twenty are the same as before');
  ok(t.ui().mi === 19 && t.text('modeLab') === 'Mode 20 of 30', 'the mode on show stays on show', t.text('modeLab'));
  t.click('#bModeList'); ok(t.doc.querySelectorAll('#detBody tr.pick').length === 30 && /up to 30/.test(t.text('detBody')), 'the list of modes has thirty rows'); t.click('#details [data-close]');
  choose(t, '2d', 5); ok(t.ui().modes === R && R.modes.length === 5 && t.ui().mi === 4 && t.text('modeLab') === 'Mode 5 of 5' && R.dropped === 0, 'fewer: the first five, without a new run', t.text('modeLab'));
  choose(t, '2d', 12, 1); ok(t.ui().modes === R && R.modes.length === 12 && both(t, '2d', 12), 'the list in Parameters does the same, and both lists show it');
  choose(t, '2d', 1); ok(R.modes.length === 1 && t.doc.getElementById('bModeNext').disabled, 'one mode has no next');
  ok(saved(t, 'femmobile.v1').cfg.nm === 1, 'the number is saved');
  t.click('[data-mode="draw"]'); choose(t, '2d', 27, 1); ok(t.ui().modes === null && t.ui().mode === 'draw', 'with no modes on screen the number is only noted');
  for (const ex of ['cantilever', 'ring', 'pile', 'portal']) { t.click('[data-ex="' + ex + '"]'); t.click('#bModes'); R = t.ui().modes; ok(R.modes.length === 27 && R.converged && rising(R.modes), ex + ': 27 modes', R.modes.length); }
  t.S().supports = []; t.click('[data-mode="draw"]'); t.click('#bModes'); R = t.ui().modes;
  ok(R.nrig === 3 && R.modes.length === 27, 'nothing holds it: 27 vibrations, and the three free motions beside them', R.modes.length + ' ' + R.nrig);
  t.click('[data-mode="draw"]'); t.api().state().prims.push({ id: 90, kind: 'line', pts: H2.wobble([[0, 0], [2, 1.5], [5, 3]], 0.05, 6, 3), closed: false }); choose(t, '2d', 30, 1); t.click('#bModes'); R = t.ui().modes;
  ok(R.modes.length === 30 && rising(R.modes), 'a hand-drawn brace added: 30 modes', R.modes.length);
  /* a frame too large for thirty: as many as fit, never fewer than a smaller number gives, and the note says so */
  { const p = [], s = []; let id = 1; for (let i = 0; i <= 9; i++) { p.push({ id: id++, kind: 'line', pts: [[i * 4, 0], [i * 4, 27]], closed: false }); s.push({ id: id++, x: i * 4, y: 0, type: 'clamp' }); } for (let j = 1; j <= 9; j++) p.push({ id: id++, kind: 'line', pts: [[0, j * 3], [36, j * 3]], closed: false });
    t.click('[data-mode="draw"]'); Object.assign(t.S(), { prims: p, supports: s, ploads: [], dloads: [], nextId: id }); choose(t, '2d', 20, 1); t.click('#bModes'); const n20 = t.ui().modes.modes.length;
    choose(t, '2d', 30); R = t.ui().modes; ok(R.modes.length >= n20 && R.modes.length < 30 && R.dropped === 30 - R.modes.length && R.converged, 'a large frame: fewer than thirty, and not fewer than twenty gave', n20 + ' ' + R.modes.length);
    ok(/modes/.test(t.text('toastText')) && /30/.test(t.text('toastText')), 'and the message says so', t.text('toastText'));
    const more = R.modes.length; choose(t, '2d', more - 2); ok(t.ui().modes === R && R.modes.length === more - 2 && R.dropped === 0, 'a number that fits shows that many and no longer counts any as missing'); }
  ok(t.errors.length === 0, '2D: no errors', t.errors.join(' | ')); t.close();
  for (const v of ODD.concat([7, 30])) {
    const cfg = { E: 210, A: 28.5, I: 1943, rho: 7850, h: 20, al: 12, grid: 0.5 }; if (v !== undefined) cfg.nm = v;
    t = H2.open({ storage: { 'femmobile.v1': JSON.stringify({ S: { prims: [], supports: [], ploads: [], dloads: [], nextId: 1 }, cfg }) } }); await t.wait(5);
    const want = v === 7 || v === 30 ? v : 20; ok(t.api().cfg.nm === want && both(t, '2d', want) && t.errors.length === 0, '2D: saved as ' + JSON.stringify(v) + ' opens as ' + want, t.api().cfg.nm); t.close();
  }

  /* ---------- the floater of beams, with the work on a second thread ---------- */
  const open3 = (nm, o) => H3.open(Object.assign({ before: (w) => { st = FW.install(w, { mode: 'ok' }); }, storage: nm === undefined ? {} : { 'femmobile3d.v1': JSON.stringify({ v: 1, nm }) } }, o || {}));
  t = open3(); await t.wait(60); t.click('#b3Open'); await t.wait(20);
  t.click('#b3Modes'); await until(() => t.ui().modes); L = t.ui().modes;
  ok(L.list.length === 20 && L.nRigid === 6 && both(t, '3d', 20), 'beam floater: twenty until another number is picked');
  choose(t, '3d', 30); ok(t.ui().modes === L, 'the twenty stay until the thirty are there'); await until(() => t.ui().modes !== L); R = t.ui().modes;
  ok(R.list.length === 30 && R.nRigid === 6 && rising(R.list) && /of 30:/.test(t.text('res3Mode')), 'thirty vibrations besides the six free motions', t.text('res3Mode'));
  ok(L.list.every((q, i) => Math.abs(q.f / R.list[i].f - 1) < 1e-8), 'the first twenty are the same');
  t.click('#b3ModePrev'); ok(t.ui().modeIx === 29, 'the thirtieth'); t.frame();
  choose(t, '3d', 8, 1); ok(t.ui().modes === R && R.list.length === 8 && t.ui().modeIx === 7 && both(t, '3d', 8), 'fewer: at once, on the last one left'); t.frame();
  t.click('#tools3 [data-m3="view"]'); choose(t, '3d', 15, 1); ok(t.ui().mode === 'view', 'with another tool in hand the number is only noted');
  t.click('#b3Modes'); ok(t.ui().mode === 'modes' && t.ui().modes.list.length === 15 && t.ui().modes === R, 'Modes then shows that many');
  choose(t, '3d', 30);
  for (const k of ['bar', 'off', 'beam']) {
    t.setInput('sel3Strut', k, 'change'); ok(t.S().opts.strut === k && t.ui().modes === null, 'struts as ' + k + ': the old modes go'); t.click('#b3Modes'); await until(() => t.ui().modes); R = t.ui().modes;
    ok(R && R.list.length === 30 && R.nRigid === 6 && rising(R.list), 'struts as ' + k + ': 30 vibrations', R && R.list.length);
  }
  ok(t.errors.length === 0, 'and no errors', t.errors.join(' | ')); t.close();
  t = open3(12); await t.wait(60); t.click('#b3Open'); await t.wait(20); t.click('#b3Modes'); choose(t, '3d', 25, 1); ok(t.ui().modes === null, 'the number changed while the first run is under way');
  await until(() => t.ui().modes); ok(t.ui().modes.want === 25 && t.ui().modes.list.length === 25, 'the run starts again for the new number', t.ui().modes && t.ui().modes.want); await t.wait(120); ok(t.ui().modes.list.length === 25 && saved(t, 'femmobile3d.v1').nm === 25, 'and the old one never comes back');
  ok(t.errors.length === 0, 'beam floater: no errors', t.errors.join(' | ')); t.close();
  for (const v of ODD.slice(1).concat([30])) { t = open3(v); await t.wait(5); const want = v === 30 ? 30 : 20; ok(t.S().nm === want && both(t, '3d', want) && t.errors.length === 0, 'beam floater: saved as ' + JSON.stringify(v) + ' opens as ' + want, t.S().nm); t.close(); }

  /* ---------- plates, shells and solids ---------- */
  const openS = (hash, o) => HS.open(Object.assign({ hash, before: (w) => { st = FW.install(w, { mode: 'ok' }); } }, o || {}));
  t = openS('#plate'); await t.wait(20); t.click('#bSModes'); await until(() => t.ui().modes); L = t.ui().modes;
  ok(L.list.length === 10 && both(t, 's', 10), 'plates: ten until another number is picked');
  t.click('#bSModePrev'); choose(t, 's', 30); ok(t.api().busy() && t.ui().modes === L && L.list.length === 10, 'the ten stay on show while the thirty are worked out'); await until(() => !t.api().busy()); R = t.ui().modes;
  ok(R.list.length === 30 && R.nRigid === 0 && R.converged && t.ui().modeIx === 9 && /^Mode 10 of 30:/.test(t.text('resSMode')), 'thirty modes, still on the tenth', t.text('resSMode'));
  t.click('#bSModeList'); ok(t.doc.querySelectorAll('#detSBody tr.pick').length === 30 && Array.from(t.doc.querySelectorAll('#detSBody tr.pick')).every((r) => /%/.test(r.children[3].textContent)), 'the list has thirty rows, each with its theory'); t.click('#detailsS [data-xs]');
  choose(t, 's', 4); ok(t.ui().modes === R && R.list.length === 4 && t.ui().modeIx === 3 && !t.api().busy(), 'fewer: at once'); t.frame();
  choose(t, 's', 30, 1); ok(R.list.length === 30 && t.ui().modes === R && !t.api().busy(), 'back to thirty: they were kept, so at once too');
  t.api().pick('tank'); ok(t.S().nm === 30 && both(t, 's', 30), 'another example keeps the number');
  t.click('#bSModes'); choose(t, 's', 6, 1); ok(t.api().busy(), 'changed during a run: a new run for the new number'); await until(() => !t.api().busy()); ok(t.ui().modes.want === 6 && t.ui().modes.list.length === 6, 'and that is the one that shows', t.ui().modes.want);
  choose(t, 's', 29); t.click('#bSStop'); ok(!t.api().busy() && t.ui().modes.list.length === 6, 'Stop keeps the six'); t.click('#bSModes'); ok(t.api().busy(), 'Modes goes on to the number that is set'); await until(() => !t.api().busy()); ok(t.ui().modes.list.length === 29, 'all 29');
  t.click('#toolsS [data-ms="view"]'); choose(t, 's', 30, 1); ok(!t.api().busy() && t.ui().modes.list.length === 29, 'with another tool in hand the number is only noted'); t.click('#bSSolve'); choose(t, 's', 20, 1); ok(t.api().busy(), 'a solve under way goes on'); await until(() => !t.api().busy()); ok(!!t.ui().result && saved(t, 'femmobile3s.v1').nm === 20, 'to its end');
  ok(t.errors.length === 0, 'plates: no errors', t.errors.join(' | ')); t.close();
  for (const v of ODD.slice(1).concat([17])) { t = HS.open({ hash: '#plate', storage: { 'femmobile3s.v1': JSON.stringify({ v: 1, id: 'plate', nm: v }) } }); await t.wait(5); const want = v === 17 ? 17 : 10; ok(t.S().nm === want && both(t, 's', want) && t.errors.length === 0, 'plates: saved as ' + JSON.stringify(v) + ' opens as ' + want, t.S().nm); t.close(); }
  /* every example: as it opens, held by nothing, and held by each kind of support on one named part, always 30 vibrations and every free motion beside them */
  t = HS.open({ hash: '#plate' }); await t.wait(10); let nCase = 0;
  for (const x of t.win.FEMSX.LIST) {
    t.api().pick(x.id); t.api().level(0); const big = t.ex().model.X.length > 9000, sup0 = t.cfg().sup, sets = [sup0]; if (!big) { sets.push({}); const seen = {}; t.ex().regions.forEach((r) => r.sup.forEach((q) => { if (!seen[q.k]) { seen[q.k] = 1; sets.push({ [r.name]: q.k }); } })); }
    for (const sup of sets) {
      t.cfg().sup = sup; t.api().changed(2); ok(t.api().modes(30) === true, x.id + ' ' + JSON.stringify(sup) + ': the modes come', t.text('toastS')); R = t.ui().modes; nCase++;
      ok(R && R.list.length === 30 && R.all.length === 30 && rising(R.list) && R.converged, x.id + ' ' + JSON.stringify(sup) + ': 30 vibrations', R && R.list.length + ' + ' + R.nRigid);
    }
    t.frame();
  }
  ok(nCase > 40 && t.errors.length === 0, nCase + ' cases, no errors', t.errors.join(' | ')); t.close();
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('STOPPED', e && e.stack); process.exit(1); });
