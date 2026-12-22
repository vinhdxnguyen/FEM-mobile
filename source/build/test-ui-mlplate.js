// Checks the ML Plate example on the page: Predict, the solver's check beside it, Difference, the slider, what the model has not learned, the sheets, and the
// model file as the published app reads it, with and without a connection.
// Run with NODE_PATH set to a folder that holds jsdom and @napi-rs/canvas, after build.js.
'use strict';
const fs = require('fs'), path = require('path'), H = require('./harnessS.js'), FW = require('./fake-worker.js');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
async function until(f, n) { for (let i = 0; i < (n || 1500); i++) { if (f()) return true; await new Promise((r) => setTimeout(r, 10)); } return false; }
const KEY = 'femmobile3s.v1', PWA = path.join(__dirname, 'dist', 'pwa'), FILE = fs.readFileSync(path.join(PWA, 'ml-plate.json'), 'utf8');
const open = async (st, o) => { const t = H.open(Object.assign({ hash: '#mlplate', calm: true }, st ? { storage: { [KEY]: JSON.stringify(Object.assign({ v: 1, ov: 3 }, st)) } } : {}, o)); await t.wait(20); t.frame(); return t; };
const line = (t) => t.text('mlLine'), toast = (t) => { const e = t.doc.getElementById('toastS'); return e.hidden ? '' : e.textContent; }, kind = (t) => (t.ui().result ? t.ui().result.kind || 'none' : ''), checked = (t) => until(() => /^Model against solver/.test(line(t)));
const lit = (t) => Array.from(t.doc.querySelectorAll('[data-ml]')).filter((b) => b.classList.contains('on')).map((b) => b.getAttribute('data-ml')).join();
(async () => {
  // ---------- 1. predict, check, compare ----------
  let t = await open(), r;
  ok(t.ex().id === 'mlplate' && t.ui().mode === 'view' && !t.hidden('mlS') && !t.hidden('mlMove') && !t.hidden('bMLPredict') && !t.doc.getElementById('bMLPredict').disabled && t.hidden('mlWho') && t.errors.length === 0, 'the example opens with Predict and the slider', t.errors.join('|'));
  ok(Array.from(t.doc.querySelectorAll('#menu [data-exo]')).some((b) => b.textContent === 'ML Plate'), 'the menu lists ML Plate');
  t.click('#bMLPredict'); r = t.ui().result; t.frame();
  ok(kind(t) === 'ml' && t.ui().mode === 'result' && r.maxU > 7e-3 && r.maxU < 8e-3 && t.texts.indexOf('Predicted by the trained model') >= 0 && lit(t) === 'ml', 'Predict shows the model\'s answer at once and says whose it is', r && r.maxU);
  ok(await checked(t), 'the solver checks it by itself', line(t)); ok(kind(t) === 'ml' && t.ui().result === r, 'and the picture stays on the prediction');
  ok(/^Model against solver: movement [+−][\d.]+ %, stress [+−][\d.]+ %\. [\d.]+ ms against \d+ ms\.$/.test(line(t)), 'the row gives both differences and both times', line(t));
  t.click('[data-ml="fe"]'); ok(kind(t) === 'fe' && lit(t) === 'fe' && t.ui().result.checks.length === 2, 'Solver shows the solver\'s answer, with its check against theory'); const fe = t.ui().result;
  { const m = parseFloat(line(t).match(/movement ([+−][\d.]+)/)[1].replace('−', '-')); ok(Math.abs(m - 100 * (r.maxU / fe.maxU - 1)) < 0.06 && Math.abs(m) < 1.5, 'the difference in the row is that of the two results', m); }
  t.click('[data-ml="diff"]'); t.frame(); ok(kind(t) === 'diff' && t.ui().result.maxU < 0.02 * fe.maxU && t.texts.indexOf('Error: model \u2212 solver') >= 0, 'Difference shows what is between them', t.ui().result.maxU / fe.maxU);
  for (const f of ['u', 'xx', 'xy', 'p1', 'vm']) { t.setInput('#resSField', f, 'change'); t.frame(); } ok(t.errors.length === 0, 'in every result', t.errors.join('|'));
  t.click('[data-ml="ml"]'); for (const f of ['u', 'yy', 'p3', 'vm']) { t.setInput('#resSField', f, 'change'); t.frame(); } ok(kind(t) === 'ml' && t.errors.length === 0, 'as the prediction is', t.errors.join('|'));
  t.click('#bSDetails'); { const b = t.text('detSBody'); ok(/The trained model beside the solver/.test(b) && /Largest movement/.test(b) && /× faster/.test(b) && /Short side over long, r = b \/ a0\.6670\.333 to 1/.test(b) && /never seen/.test(b) && /How it works/.test(b) && !/undefined|NaN/.test(b), 'Details compares them, says what was asked, what it has learned and how well', b.slice(0, 600)); ok(!/in balance/.test(b), 'and claims no balance of loads and supports for a prediction'); }
  t.click('#detailsS [data-xs]'); ok(t.hidden('bSTime') !== false || !t.doc.getElementById('bSTime'), 'a prediction starts no run in time');
  t.click('[data-ml="fe"]'); t.click('#bSDetails'); { const b = t.text('detSBody'); ok(/The trained model beside the solver/.test(b) && /Check against theory/.test(b) && /Navier/.test(b) && /in balance/.test(b), 'the solver\'s Details keep their own checks'); } t.click('#detailsS [data-xs]');
  // ---------- 2. the slider ----------
  t.click('[data-ml="ml"]'); const slide = (k, v) => { t.setInput('#mlKey', k, 'change'); t.setInput('#mlPos', v); };
  const at = (n) => [t.ex().model.X[3 * n], t.ex().model.X[3 * n + 1]];
  slide('x', -0.9); ok(t.ex().opt.x === -0.9 && kind(t) === 'ml' && at(t.ui().result.maxUAt)[0] < -0.2 && /checking/.test(line(t)), 'the load moves with the slider and the prediction follows', at(t.ui().result.maxUAt).join() + line(t)); ok(await checked(t), 'the solver checks once the slider rests', line(t));
  slide('lx', 9); ok(t.ex().opt.lx === 3 && t.ex().opt.x === 0, 'the load can be made as long as the plate, which brings it to the middle', JSON.stringify(t.ex().opt));
  slide('b', 1.25); ok(t.ex().opt.b === 1.25 && Math.abs(t.ex().opt.ly - 0.375) < 1e-12 && Math.abs(t.ex().opt.y - 0.1875) < 1e-12, 'with another side the load keeps its share of the plate', JSON.stringify(t.ex().opt));
  { const p = t.doc.getElementById('mlPos'); ok(Math.abs(+p.min - 1) < 1e-9 && Math.abs(+p.max - 9) < 1e-9, 'a side goes as far as the model has learned', p.min + ' ' + p.max); }
  const u0 = t.ui().result.maxU; slide('t', 0.04); ok(t.cfg().mats[0].t === 0.04 && kind(t) === 'ml' && u0 / t.ui().result.maxU > 7 && u0 / t.ui().result.maxU < 8.1 && t.text('mlVal') === '40 mm', 'the thickness too', u0 / t.ui().result.maxU);
  t.click('#bMLUp'); ok(t.cfg().mats[0].t > 0.04 && kind(t) === 'ml', 'and the steps beside it'); ok(await checked(t) && t.errors.length === 0, 'without an error', t.errors.join('|'));
  // ---------- 3. what it has not learned ----------
  t.click('#toolsS [data-ms="support"]'); t.tapRegion('Left edge'); t.click('#supSBtns [data-sup="fix"]'); t.click('#toolsS [data-ms="view"]'); t.click('#bMLPredict'); ok(kind(t) === 'ml' && await checked(t), 'an edge can be fixed', line(t));
  t.click('#toolsS [data-ms="support"]'); t.tapRegion('Left edge'); t.click('#supSBtns [data-sup="free"]'); t.click('#toolsS [data-ms="view"]');
  ok(/^Not predicted: the left edge is free/.test(line(t)) && t.doc.getElementById('bMLPredict').disabled && !t.ui().result, 'with a free edge it says why there is no prediction', line(t));
  t.api().solve(); await until(() => !!t.ui().result); ok(kind(t) === 'fe' && t.hidden('mlWho') && /Not predicted/.test(line(t)), 'Solve still works it out'); t.click('#bSDetails'); ok(/Not predicted: the left edge is free/.test(t.text('detSBody')), 'and Details says it too'); t.click('#detailsS [data-xs]');
  t.click('#bSParams'); t.click('#bSReset'); ok(JSON.stringify(t.ex().opt) === '{"a":3,"b":2,"x":0.5,"y":0.3,"lx":0.9,"ly":0.6}' && t.cfg().sup['Left edge'] === 'ss' && t.cfg().mats[0].t === 0.02 && t.doc.getElementById('bSReset').disabled, 'the starting set-up comes back whole', JSON.stringify(t.ex().opt));
  // ---------- 4. the boxes in Parameters ----------
  t.setInput('#partsS [data-num="a"]', '7', 'change'); ok(t.ex().opt.a === 7 && !t.doc.getElementById('bSReset').disabled, 'a side typed is taken'); await until(() => !t.api().busy()); ok(/Not predicted: the long side is 3\.5 times/.test(line(t)), 'also beyond what the model has learned, and it says so', line(t));
  t.setInput('#partsS [data-num="a"]', '0', 'change'); ok(t.ex().opt.a === 7 && /between 0\.1 and 50 m/.test(toast(t)) && t.doc.querySelector('[data-num="a"]').value === '7', 'a side of nothing is refused', toast(t));
  t.setInput('#partsS [data-num="a"]', '4', 'change'); t.click('#modelS [data-xs]'); await until(() => !t.api().busy()); if (t.ui().mode !== 'view') t.click('#toolsS [data-ms="view"]'); t.click('#bMLPredict'); ok(kind(t) === 'ml', 'and back inside it predicts again');
  t.click('#bSParams'); t.setInput('#matS [data-mat="nu"]', '0.2', 'change'); ok(kind(t) === 'ml' && t.cfg().mats[0].nu === 0.2, 'a value of the steel typed over a prediction is predicted again');
  for (const lv of [0, 2]) { t.click('[data-lv="' + lv + '"]'); ok(kind(t) === 'ml' && t.S().level === lv && await checked(t), 'on another mesh too', line(t)); } t.click('#modelS [data-xs]'); t.click('#bSDetails'); ok(/The solver is on another mesh here/.test(t.text('detSBody')), 'where Details says that the meshes differ'); t.click('#detailsS [data-xs]'); ok(t.errors.length === 0, 'without an error', t.errors.join('|'));
  // the example is left and comes back as it was; the rows are gone meanwhile
  const kept = JSON.stringify(t.ex().opt), store = {}; t.win.FEMSketchS.pick('plate'); ok(t.hidden('mlS') && t.hidden('mlMove') && t.doc.querySelectorAll('#partsS [data-num]').length === 0, 'another example has none of these rows');
  t.win.FEMSketchS.pick('mlplate'); ok(JSON.stringify(t.ex().opt) === kept && !t.hidden('mlS'), 'the plate keeps its numbers'); await t.wait(450); for (let i = 0; i < t.win.localStorage.length; i++) { const k = t.win.localStorage.key(i); store[k] = t.win.localStorage.getItem(k); } t.close();
  t = H.open({ storage: store, calm: true }); await t.wait(20); ok(t.ex() && t.ex().id === 'mlplate' && JSON.stringify(t.ex().opt) === kept, 'also after the page was closed', t.ex() && JSON.stringify(t.ex().opt));
  // modes and heat work on it as on any plate, with no rows of the model in the way
  t.api().modes(3); ok(t.ui().mode === 'modes' && t.hidden('mlS') && Math.abs(t.ui().modes.list[0].f / t.ui().modes.refs[0] - 1) < 0.01, 'its vibration modes agree with theory'); t.close();
  // ---------- 5. on a second thread, as on a phone ----------
  { let w; t = await open(null, { before: (win) => { w = FW.install(win); } }); t.click('#bMLPredict'); ok(kind(t) === 'ml' && await checked(t) && w.posted.some((p) => p.kind === 'solveS') && kind(t) === 'ml' && !t.api().busy(), 'with a second thread the solver checks there', line(t));
    t.click('[data-ml="fe"]'); ok(kind(t) === 'fe' && t.ui().result.maxU > 0, 'and its answer is there'); t.setInput('#mlKey', 'y', 'change'); t.setInput('#mlPos', 0.1); t.click('#bSSolve'); ok(await until(() => kind(t) === 'fe') && t.errors.length === 0, 'Solve pressed while the check waits is the solver\'s answer', t.errors.join('|')); w.stats && 0; t.close(); }
  // ---------- 6. the published page reads the model from the file beside it ----------
  { const page = path.join(PWA, 'index.html'), html = fs.readFileSync(page, 'utf8'), asked = []; ok(html.indexOf('id="mlPlateModel"') < 0 && html.indexOf('"beams":{') < 0, 'the published page does not carry the model');
    const net = (good) => ({ file: page, before: (win) => { win.fetch = (u) => { asked.push(String(u)); return good ? new Promise((done) => setTimeout(() => done({ ok: true, json: () => Promise.resolve(JSON.parse(FILE)) }), 60)) : Promise.reject(new Error('offline')); }; } });
    t = H.open(Object.assign({ hash: '#plate', calm: true }, net(true))); await t.wait(80); ok(asked.length === 0, 'another example does not ask for it'); t.win.FEMSketchS.pick('mlplate'); ok(asked.join() === 'ml-plate.json' && /on its way/.test(line(t)) && t.doc.getElementById('bMLPredict').disabled, 'the example asks for it once', asked.join() + line(t));
    ok(await until(() => !t.doc.getElementById('bMLPredict').disabled), 'and is ready when it is there'); t.click('#bMLPredict'); ok(kind(t) === 'ml' && await checked(t) && asked.length === 1, 'it predicts the same way', line(t)); t.close();
    t = await open(null, net(false)); await until(() => /could not be read/.test(line(t))); ok(/could not be read/.test(line(t)) && t.doc.getElementById('bMLPredict').disabled && t.errors.length === 0, 'without the file it says so', line(t) + t.errors.join('|')); t.api().solve(); await until(() => !!t.ui().result); ok(kind(t) === 'fe' && /could not be read/.test(line(t)), 'and the solver still works'); t.close();
    ok(/'ml-plate\.json'/.test(fs.readFileSync(path.join(PWA, 'sw.js'), 'utf8')), 'the offline copy keeps the file'); }
  console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
