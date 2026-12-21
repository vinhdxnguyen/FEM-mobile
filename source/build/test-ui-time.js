// Tests of the water settings and of the run in time on the phone-sized screens, in the built page (dist/index.html).
// NODE_PATH=<folder with jsdom and @napi-rs/canvas> node build/test-ui-time.js
const H2 = require('./harness.js');
const HS = require('./harnessS.js');
const FW = require('./fake-worker.js');   // jsdom has no Worker: this one runs the worker's script on a real second thread
let pass = 0, fail = 0;
function ok(c, msg) { if (c) pass++; else { fail++; console.log('FAIL', msg); } }
function near(a, b, tol, msg) { ok(Math.abs(a - b) <= tol * Math.max(1e-300, Math.abs(b)), msg + ' (' + a + ' vs ' + b + ')'); }
async function until(fn, ms) { const t0 = Date.now(); while (Date.now() - t0 < (ms || 20000)) { if (fn()) return true; await new Promise((r) => setTimeout(r, 15)); } return false; }
const KEY = 'femmobile.v1';
const run = (t) => t.win.FEMTime.run();
const done = (t) => until(() => { const T = run(t); return !!T && T.done; }, 60000);
const toast2 = (t) => (t.hidden('toast') ? '' : t.text('toastText'));
const toastS = (t) => (t.hidden('toastS') ? '' : t.text('toastS'));
async function solve2(t) { t.click('#bSolve'); return until(() => t.ui().mode === 'result' && !!t.ui().result); }

(async function () {
  let t, T, r;

  /* ---------- A. water and waves on the sketch ---------- */
  t = H2.open({});
  await t.wait(30);
  ok(t.errors.length === 0, 'page loads without errors: ' + t.errors.join(' | '));
  ok(!!t.win.FEMTime && !!t.win.FEMSea && !!t.win.FEMDyn, 'the new parts are in the page');
  ok(/Water and waves/.test(t.text('params2')) && !/Water and waves/.test(t.text('menu')), 'Parameters has the water section');
  ok(t.doc.getElementById('swSea').checked === false && t.hidden('seaBox'), 'water is off at the start and its values are folded away');
  ok(!!t.doc.getElementById('bTime') && !!t.doc.getElementById('bSTime') && t.hidden('timeBar'), 'the In time buttons exist and the bar is hidden');
  ok(t.doc.querySelectorAll('#menu [data-ex]').length === 4, 'four sketch examples, the pile among them');
  // a cantilever without water: nothing about waves in the result
  t.api().example('cantilever'); await t.wait(20);
  ok(await solve2(t), 'cantilever solves');
  const dry = t.ui().result.maxDisp;
  ok(!t.ui().result.sea, 'no water, no wave load in the result');
  t.click('#bDetails'); ok(!/Wave and current/.test(t.text('details')), 'and none in the details'); t.click('#backdrop');
  // switch the water on by hand
  t.click('#bParams');
  const sw = t.doc.getElementById('swSea'); sw.checked = true; sw.dispatchEvent(new t.win.Event('change', { bubbles: true }));
  ok(t.api().cfg.sea.on && !t.hidden('seaBox'), 'the switch turns water on and shows its values');
  ok(/The wave is [\d.]+ m long/.test(t.text('seaInfo')), 'the wave length is told: ' + t.text('seaInfo'));
  ok(JSON.parse(t.win.localStorage.getItem(KEY)).cfg.sea.on === true, 'the choice is kept');
  t.setInput('seaH', 40, 'change');
  ok(/break/.test(t.text('seaInfo')) && t.doc.getElementById('seaInfo').className === 'warn', 'a wave too high for the depth gets a warning');
  t.setInput('seaH', 2, 'change');
  ok(!/break/.test(t.text('seaInfo')) && t.api().cfg.sea.H === 2, 'and loses it when lowered');
  const swl0 = t.api().cfg.sea.swl;
  t.setInput('seaSwl', t.api().cfg.sea.bed - 1, 'change');
  ok(t.api().cfg.sea.swl === swl0 && /above the sea bed/.test(toast2(t)), 'a water level below the sea bed is refused');
  ok(+t.doc.getElementById('seaSwl').value === swl0, 'and the box goes back');
  t.setInput('seaMg', 50, 'change');
  near(t.api().cfg.sea.mg, 0.05, 1e-12, 'marine growth is typed in mm');
  t.setInput('seaMg', 0, 'change');
  t.setInput('seaT', 0, 'change');
  ok(t.api().cfg.sea.T > 0, 'a wave period of zero is not taken');
  t.click('#backdrop');
  ok(t.ui().mode === 'result' && !!t.ui().result, 'a change of the water solves again when a result was on show');
  t.close();

  /* ---------- B. the pile in waves: solve ---------- */
  t = H2.open({});
  await t.wait(30);
  t.click('#bMenu'); t.click('#menu [data-ex="pile"]'); await t.wait(20);
  const sea = t.api().cfg.sea;
  ok(sea.on && sea.swl === 20 && sea.bed === 0 && sea.H === 4 && sea.T === 8 && sea.D === 1 && sea.CD === 0.65 && sea.CM === 1.6, 'the example sets the water and the pile');
  ok(t.api().cfg.A === 765.8 && t.api().cfg.rho === 7850, 'and the pile section');
  ok(t.texts.some((s) => /Still water y = 20 m/.test(s)) && t.texts.some((s) => /Sea bed y = 0 m/.test(s)), 'the water level and the sea bed are named in the picture');
  ok(await solve2(t), 'the pile solves');
  r = t.ui().result;
  ok(r.ok && r.sea && Math.abs(r.sea.fx) > 20 && Math.abs(r.sea.fx) < 40, 'the wave load is in the result: ' + (r.sea && r.sea.fx));
  near(r.sea.depth, 20, 1e-9, 'twenty metres of water'); ok(r.sea.len > 80 && r.sea.len < 95, 'the wave length for 8 s in 20 m: ' + r.sea.len);
  near(r.seaTau, r.sea.phase * Math.PI / 180, 1e-12, 'the wave is drawn at the instant it was solved for');
  near(r.maxDisp, 0.0353, 0.01, 'top movement at the worst instant');
  t.click('#bDetails');
  const det = t.text('details');
  ok(/Wave and current load/.test(det) && /about the sea bed/.test(det) && /instant of its largest sideways push/.test(det), 'the details explain the wave load');
  ok(det.indexOf('Sideways ' + Math.abs(r.sea.fx).toFixed(1) + ' kN') >= 0, 'and give its size in kN');
  t.click('#backdrop');
  const still = r.maxDisp;

  /* ---------- C. the pile in waves: in time ---------- */
  t.click('#bTime'); await t.wait(20);
  ok(!t.hidden('timeS') && !t.hidden('backdrop'), 'In time opens its sheet');
  ok(t.hidden('tmHowBox'), 'with a wave there is no choice of how the load comes on');
  ok(/wave from Parameters/.test(t.text('tmWhat')), 'the sheet says the wave runs through');
  ok(/own first period is [\d.]+ s/.test(t.text('tmInfo')) && /wave period 8 s/.test(t.text('tmInfo')) && /steps of/.test(t.text('tmInfo')), 'the plan is told: ' + t.text('tmInfo'));
  near(+t.doc.getElementById('tmLen').value, 48, 1e-6, 'six wave periods are offered');
  near(+t.doc.getElementById('tmZeta').value, 2, 1e-9, '2 % damping is offered');
  ok(!t.doc.getElementById('tmRun').disabled, 'Run can be pressed');
  t.setInput('tmLen', 24, 'change');
  ok(/steps of/.test(t.text('tmInfo')) && +t.doc.getElementById('tmLen').value > 23.9 && +t.doc.getElementById('tmLen').value < 24.1, 'a shorter run is planned anew');
  t.setInput('tmLen', '', 'change');
  near(+t.doc.getElementById('tmLen').value, 48, 1e-6, 'an empty length goes back to the offer');
  t.click('#tmRun');
  ok(t.hidden('timeS') && t.hidden('backdrop'), 'Run closes the sheet');
  ok(/Setting up/.test(toast2(t)), 'and says it is setting up');
  ok(await done(t), 'the run finishes');
  T = run(t);
  ok(t.errors.length === 0, 'no errors during the run: ' + t.errors.join(' | '));
  ok(!t.hidden('timeBar') && t.text('tClose') === 'Close' && !t.doc.getElementById('tPlay').hidden && !t.doc.getElementById('tPos').disabled, 'the bar is ready with Play, the slider and Close');
  ok(T.wave && T.run.Tw === 8 && T.frames > 100, 'it was a wave run with many kept states');
  ok(T.top / still > 0.97 && T.top / still < 1.10, 'the peak is close to the static worst instant for this stiff pile: ' + T.top / still);
  ok(/Largest movement .* at .* times the resting/.test(toast2(t)), 'the result is told: ' + toast2(t));
  r = t.ui().result;
  ok(!!r.timeNote && /largest movement/.test(r.timeNote), 'the peak state is on show and marked as a state in time');
  near(r.maxDisp, T.top, 5e-3, 'the picture shows the peak');
  ok(/^t = /.test(t.text('tNow')), 'the bar gives the time: ' + t.text('tNow'));
  ok(T.vm && T.vm.v > 5e6 && T.vm.v < 60e6, 'the largest stress over the run is found: ' + (T.vm && T.vm.v));
  // slider
  t.setInput('tPos', 60, 'input'); await t.wait(10);
  r = t.ui().result;
  near(r.t, 60 * T.run.every * T.run.dt, 1e-9, 'the slider shows the state at its time');
  ok(r.seaTau > 0 && r.maxDisp < T.top && !T.onPeak, 'with the wave at that instant');
  t.setInput('tPos', 0, 'input'); await t.wait(10);
  ok(t.ui().result.maxDisp === 0 && t.ui().result.seaAmp === 0, 'the first state is the structure at rest in still water');
  t.click('#tPeak'); await t.wait(10);
  near(t.ui().result.maxDisp, T.top, 5e-3, 'Peak goes back to the peak');
  // details and chart
  t.click('#bDetails');
  ok(/state of the largest movement/.test(t.text('details')) && !/Reactions/.test(t.text('details')), 'details carry the note and leave the support forces out');
  t.click('#backdrop');
  t.click('#tChart'); await t.wait(10);
  const ch = t.text('tcBody');
  ok(!t.hidden('timeC') && !!t.doc.querySelector('#tcBody svg.tchart polyline'), 'the chart opens with a curve');
  ok(/Wave of 8 s passing/.test(ch) && /Own first period/.test(ch) && /Damping/.test(ch) && /2 % of critical/.test(ch) && /Morison/.test(ch) && /Newmark/.test(ch), 'and says what was run');
  ok(/Largest stress \(von Mises\) over the run/.test(ch), 'with the largest stress');
  t.click('#timeC [data-xt]');
  ok(t.hidden('timeC') && t.hidden('backdrop'), 'Done closes the chart');
  // play
  t.click('#tPlay'); await t.wait(250);
  ok(t.text('tPlay') === 'Pause' && !t.ui().result.timeNote.match(/largest/), 'Play runs through the states');
  t.click('#tPlay');
  ok(t.text('tPlay') === 'Play', 'and can be paused');
  // close
  t.click('#tClose'); await t.wait(10);
  r = t.ui().result;
  ok(t.hidden('timeBar') && !run(t) && !r.timeNote, 'Close hides the bar and frees the run');
  near(r.maxDisp, still, 1e-12, 'and brings the resting answer back');
  ok(t.ui().mode === 'result', 'still in the result');

  /* ---------- D. leaving a run in other ways ---------- */
  t.click('#bTime'); await t.wait(10); t.click('#tmRun'); ok(await done(t), 'a second run');
  ok(await solve2(t) && t.hidden('timeBar') && !run(t) && !t.ui().result.timeNote, 'Solve leaves the run');
  t.click('#bTime'); await t.wait(10); t.click('#tmRun'); ok(await done(t), 'a third run');
  t.click('#tools button[data-mode="draw"]'); await t.wait(10);
  ok(t.hidden('timeBar') && !run(t) && t.ui().mode !== 'result', 'going back to drawing leaves the run');
  ok(await solve2(t), 'and Solve works after it');
  // Stop while it runs: a long run on purpose
  t.click('#bTime'); await t.wait(10); t.setInput('tmLen', 4000, 'change'); t.click('#tmRun');
  ok(await until(() => { const q = run(t); return !!q && !q.done && q.run.step() > 0; }, 20000), 'a long run starts');
  ok(t.text('tClose') === 'Stop' && t.doc.getElementById('tPlay').hidden && /Running: step/.test(toast2(t)), 'the bar offers Stop while it runs');
  t.click('#bTime');
  ok(t.hidden('timeS'), 'the sheet does not open over a run that is going');
  t.click('#tClose'); await t.wait(60);
  ok(!run(t) && t.hidden('timeBar') && !t.ui().result.timeNote && toast2(t) === '', 'Stop ends it and brings the resting answer back');
  near(t.ui().result.maxDisp, still, 1e-12, 'unchanged');
  ok(t.errors.length === 0, 'no errors: ' + t.errors.join(' | '));
  t.close();

  /* ---------- E. a load put on at once, without water ---------- */
  t = H2.open({});
  await t.wait(30);
  t.api().example('cantilever'); await t.wait(20);
  ok(await solve2(t), 'cantilever solves');
  const rest = t.ui().result.maxDisp;
  t.click('#bTime'); await t.wait(10);
  ok(!t.hidden('tmHowBox') && t.doc.querySelector('#tmHow button.on').getAttribute('data-how') === 'sudden', 'without water the load comes on at once unless chosen otherwise');
  ok(t.hidden('tmPBox'), 'no time to type for a load put on at once');
  ok(/loads on the structure are put on in time/.test(t.text('tmWhat')), 'the sheet explains it');
  t.setInput('tmZeta', 0, 'change');
  t.click('#tmRun'); ok(await done(t), 'the run finishes');
  T = run(t);
  ok(T.top / rest > 1.9 && T.top / rest < 2.05, 'a load put on at once moves the tip about twice as far: ' + T.top / rest);
  ok(/times the resting/.test(toast2(t)), 'the toast compares with the resting answer');
  t.click('#tChart'); ok(/At once/.test(t.text('tcBody')) && /0 % of critical/.test(t.text('tcBody')), 'the chart names the load and the damping'); t.click('#timeC [data-xt]');
  // rising load
  t.click('#bTime'); await t.wait(10);
  ok(!t.hidden('timeS'), 'the sheet opens again from a finished run');
  t.click('#tmHow [data-how="pulse"]');
  ok(/Lasts/.test(t.text('tmPName')) && /swells/.test(t.text('tmHowHint')), 'a pulse asks how long it lasts');
  t.click('#tmHow [data-how="ramp"]');
  ok(!t.hidden('tmPBox') && +t.doc.getElementById('tmP').value > 0, 'a rising load asks for its rise time and offers the own period');
  const T1 = +t.doc.getElementById('tmP').value;
  t.setInput('tmP', T1 * 30, 'change');
  t.click('#tmRun'); ok(await done(t), 'the slow run finishes');
  T = run(t);
  ok(T.top / rest > 0.99 && T.top / rest < 1.05, 'a load that rises slowly gives the resting answer: ' + T.top / rest);
  t.click('#bTime'); await t.wait(10); t.click('#tmHow [data-how="harmonic"]');
  ok(/One swing takes/.test(t.text('tmPName')), 'a swinging load asks how long one swing takes');
  t.setInput('tmZeta', 5, 'change'); t.setInput('tmP', T1 * 2, 'change');
  t.click('#tmRun'); ok(await done(t), 'the swinging run finishes');
  T = run(t);
  ok(T.top / rest > 1.2 && T.top / rest < 1.6, 'a load swinging at half the own frequency: ' + T.top / rest);
  t.click('#tClose'); await t.wait(10);
  near(t.ui().result.maxDisp, rest, 1e-12, 'the resting answer is back');
  // no load: the sheet says why it cannot run
  t.api().example('cantilever'); await t.wait(10);
  t.api().state().ploads.length = 0; t.api().state().dloads.length = 0;
  t.click('#bSolve'); await t.wait(100);
  ok(t.ui().mode !== 'result' && toast2(t) !== '', 'without a load there is no result: ' + toast2(t));
  t.click('#bTime'); await t.wait(10);
  ok(t.hidden('timeS') && !run(t), 'and no run in time is offered from the drawing');
  ok(t.errors.length === 0, 'no errors: ' + t.errors.join(' | '));
  t.close();

  /* ---------- F. plates, shells and solids ---------- */
  t = HS.open({});
  await t.wait(30);
  t.api().open('plate'); await t.wait(30);
  ok(t.api().solve(), 'the plate solves'); await until(() => !!t.ui().result && !t.api().busy());
  const base = t.ui().result, f0 = t.S().field, uRest = base.maxU, vmRest = base.maxVm;
  ok(t.shown('#bSTime'), 'In time shows beside the result');
  t.click('#bSTime'); await t.wait(20);
  ok(!t.hidden('timeS') && !t.hidden('tmHowBox'), 'the sheet opens with the choice of load');
  ok(/own first period is about/.test(t.text('tmInfo')) && /unknowns/.test(t.text('tmInfo')), 'the plan: ' + t.text('tmInfo'));
  t.setInput('tmZeta', 0, 'change');
  t.click('#tmRun');
  let sawLight = false;
  await until(() => { const q = run(t); if (q && !q.done && t.ui().result && t.ui().result.light) sawLight = true; return !!q && q.done; }, 60000);
  T = run(t);
  ok(!!T && T.done, 'the run finishes');
  ok(t.errors.length === 0, 'no errors during the run: ' + t.errors.join(' | '));
  ok(T.top / uRest > 1.85 && T.top / uRest < 2.15, 'a load put on at once: about twice the resting answer: ' + T.top / uRest);
  r = t.ui().result;
  ok(!r.light && !!r.timeNote && r.maxVm > 1.5 * vmRest && r.maxVm < 2.3 * vmRest, 'the peak state has all its stresses: ' + r.maxVm / vmRest);
  near(r.maxU, T.top, 1e-6, 'and the peak movement');
  ok(t.S().field === f0 && !t.doc.getElementById('resSField').disabled, 'the field of the resting result stays chosen at the peak');
  ok(/times the resting/.test(toastS(t)), 'the toast: ' + toastS(t));
  ok(!t.hidden('timeBar') && t.doc.getElementById('timeBar').previousElementSibling.id === 'oSResult', 'the bar sits under the result row of this screen');
  t.frame();
  t.setInput('tPos', 30, 'input'); await t.wait(10); t.frame();
  r = t.ui().result;
  ok(r.light && t.S().field === 'u' && t.doc.getElementById('resSField').disabled, 'a state from the slider shows movement only');
  ok(r.maxU <= T.top * 1.000001 && r.span && Math.abs(r.span[1] - T.top) < 1e-9 * T.top, 'on the color range of the whole run');
  t.click('#bSDetails'); await t.wait(10);
  ok(!t.hidden('timeC') && /factored once/.test(t.text('tcBody')) && /about/.test(t.text('tcBody')), 'Details opens the chart for such a state');
  t.click('#timeC [data-xt]');
  t.click('#tPeak'); await t.wait(10);
  ok(!t.ui().result.light && t.S().field === f0, 'Peak brings the full state back');
  t.click('#bSDetails'); await t.wait(10);
  const dS = t.text('detSBody');
  ok(/state of the largest movement/.test(dS) && /one instant of a run in time/.test(dS) && !/in balance/.test(dS), 'its details carry the note and leave the balance to the resting answer');
  t.click('#backdrop');
  t.click('#tClose'); await t.wait(10);
  r = t.ui().result;
  ok(r === base && !r.timeNote && t.S().field === f0 && !t.doc.getElementById('resSField').disabled && t.hidden('timeBar') && !run(t), 'Close brings the resting result back as it was');
  t.click('#bSDetails'); ok(/in balance/.test(t.text('detSBody')), 'with its full details'); t.click('#backdrop');
  // changing a value leaves the run
  t.click('#bSTime'); await t.wait(10); t.click('#tmRun'); ok(await done(t), 'a second run');
  t.api().level(0); await until(() => !!t.ui().result && !t.api().busy() && !t.ui().result.timeNote);
  ok(!run(t) && t.hidden('timeBar'), 'a change of mesh leaves the run');
  // a solid
  t.api().open('beam'); await t.wait(30); t.api().solve(); await until(() => !!t.ui().result && !t.api().busy());
  const ub = t.ui().result.maxU;
  t.click('#bSTime'); await t.wait(10); t.setInput('tmZeta', 0, 'change'); t.click('#tmRun'); ok(await done(t), 'a run on a solid');
  T = run(t);
  ok(T.top / ub > 1.7 && T.top / ub < 2.1, 'solid beam, load at once: ' + T.top / ub);
  t.click('#bSBack'); await t.wait(10);
  ok(!run(t) && t.hidden('timeBar'), 'leaving the screen leaves the run');
  ok(t.errors.length === 0, 'no errors: ' + t.errors.join(' | '));
  t.close();

  /* ---------- G. plates, shells and solids with a second thread ---------- */
  let st = null;
  t = HS.open({ before: (w) => { st = FW.install(w, {}); } });
  await t.wait(30);
  t.api().open('plate'); await t.wait(30);
  t.click('#bSSolve'); ok(await until(() => !!t.ui().result && !t.api().busy()), 'the plate solves on the second thread');
  ok(t.win.FEMBG.can() && st.made === 1, 'a worker did it');
  const baseG = t.ui().result, uG = baseG.maxU, fixSum = baseG.fix.length, FG = baseG.F.length;
  t.click('#bSTime'); await t.wait(20); t.setInput('tmZeta', 0, 'change'); t.click('#tmRun');
  ok(!t.hidden('timeBar') && t.text('tClose') === 'Stop' && !!run(t) && run(t).run.far && !!run(t).job, 'the bar is there at once with Stop, and the run is on the second thread');
  let worst = 0, last = Date.now(), live = false; const iv = setInterval(() => { const now = Date.now(); worst = Math.max(worst, now - last); last = now; }, 2);
  await until(() => { const q = run(t); if (q && !q.done && t.ui().result && t.ui().result.light) live = true; return !!q && q.done; }, 60000);
  clearInterval(iv);
  T = run(t);
  ok(!!T && T.done && !T.job, 'the run finishes');
  ok(t.errors.length === 0, 'no errors: ' + t.errors.join(' | '));
  ok(st.posted.some((p) => p.kind === 'timeS' && p.tr === 3), 'the job went to the worker with its arrays handed over: ' + JSON.stringify(st.posted.slice(-2)));
  ok(baseG.fix.length === fixSum && baseG.F.length === FG && baseG.U.length > 0, 'the resting result kept its own arrays');
  ok(T.top / uG > 1.85 && T.top / uG < 2.15, 'the same answer as on the page: ' + T.top / uG);
  ok(worst < 400, 'the page stayed free while it ran: longest pause ' + worst + ' ms');
  ok(T.frames === Math.floor(T.run.steps / T.run.every) + 1 && T.run.frame(T.frames - 1) instanceof Float32Array, 'every kept state arrived');
  r = t.ui().result;
  ok(!r.light && !!r.timeNote && Math.abs(r.maxU - T.top) < 1e-9 * T.top, 'the peak state shows with its stresses');
  t.setInput('tPos', 20, 'input'); await t.wait(10); t.frame();
  ok(t.ui().result.light && t.ui().result.maxU > 0, 'the slider shows the states that came from the worker');
  t.click('#tChart'); await t.wait(10);
  ok(/factored once/.test(t.text('tcBody')) && /MB/.test(t.text('tcBody')), 'the chart names the solver the worker used'); t.click('#timeC [data-xt]');
  const peakFar = T.top;
  t.click('#tClose'); await t.wait(10);
  ok(t.ui().result === baseG && !run(t), 'Close brings the resting result back');
  // the same run on the page's own thread gives the same numbers
  const pg = t.win.FEMDyn.m3s(t.win.FEMS, t.ex().model, baseG.fix, baseG.F, { U: baseG.U, zeta: 0 }); while (!pg.done) pg.go(50);
  ok(pg.state().peak === peakFar, 'worker and page give the same peak: ' + pg.state().peak + ' vs ' + peakFar); pg.free();
  // Stop while it runs
  t.api().level(2); ok(await until(() => !!t.ui().result && !t.api().busy(), 60000), 'a finer plate solves');
  const made = st.made;
  t.click('#bSTime'); await t.wait(20); t.setInput('tmLen', 50, 'change'); t.click('#tmRun');
  ok(await until(() => { const q = run(t); return !!q && !q.done && q.run.step() > 0; }, 30000), 'a long run is under way: ' + (run(t) && run(t).run.steps) + ' steps');
  ok(/Running: step/.test(toastS(t)), 'it says how far it is: ' + toastS(t));
  const ended = st.ended;
  t.click('#tClose'); await t.wait(50);
  ok(!run(t) && t.hidden('timeBar') && st.ended === ended + 1 && !t.win.FEMBG.busy(), 'Stop ends the run and its worker');
  ok(!t.ui().result.timeNote && toastS(t) === '', 'and the resting result is back');
  // a new solve takes the place of a run
  t.click('#bSTime'); await t.wait(20); t.click('#tmRun');
  ok(await until(() => { const q = run(t); return !!q && !q.done && q.run.step() > 0; }, 30000), 'another long run is under way');
  t.api().level(1); await t.wait(20);
  ok(!run(t) && t.hidden('timeBar'), 'a change of mesh ends it');
  ok(await until(() => !!t.ui().result && !t.api().busy() && !t.ui().result.timeNote, 60000), 'and the new mesh solves');
  ok(t.errors.length === 0, 'no errors: ' + t.errors.join(' | '));
  st.closeAll(); t.close();
  // where a worker cannot be made, the run goes on the page as before
  t = HS.open({ before: (w) => { st = FW.install(w, { mode: 'throw' }); } });
  await t.wait(30);
  t.api().open('plate'); await t.wait(30);
  t.click('#bSSolve'); ok(await until(() => !!t.ui().result && !t.api().busy()), 'no worker: the plate solves on the page');
  const uN = t.ui().result.maxU;
  t.click('#bSTime'); await t.wait(20); t.setInput('tmZeta', 0, 'change'); t.click('#tmRun'); ok(await done(t), 'no worker: the run finishes on the page');
  ok(!run(t).run.far && run(t).top / uN > 1.85 && run(t).top / uN < 2.15, 'with the same answer');
  st.closeAll(); t.close();

  console.log(fail ? `\n${fail} FAILED, ${pass} passed` : `\nall ${pass} passed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('ERROR', e && e.stack || e); process.exit(1); });
