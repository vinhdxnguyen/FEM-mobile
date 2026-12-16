// Tests of heat on the plates, shells and solids screen, in the built page (dist/index.html).
// NODE_PATH=<folder with jsdom and @napi-rs/canvas> node build/test-ui-heat.js
const HS = require('./harnessS.js');
const FW = require('./fake-worker.js');   // jsdom has no Worker: this one runs the worker's script on a real second thread
let pass = 0, fail = 0;
function ok(c, msg) { if (c) pass++; else { fail++; console.log('FAIL', msg); } }
function near(a, b, tol, msg) { ok(Math.abs(a - b) <= tol * Math.max(1e-300, Math.abs(b)), msg + ' (' + a + ' vs ' + b + ')'); }
async function until(fn, ms) { const t0 = Date.now(); while (Date.now() - t0 < (ms || 20000)) { if (fn()) return true; await new Promise((r) => setTimeout(r, 15)); } return false; }
const KEY = 'femmobile3s.v1';
const run = (t) => t.win.FEMHeatUI.run();
const done = (t) => until(() => { const T = run(t); return !!T && T.done; }, 60000);
const toast = (t) => (t.hidden('toastS') ? '' : t.text('toastS'));
const solved = (t) => until(() => !!t.ui().result && !t.api().busy(), 60000);
const val = (t, id) => (id.charAt(0) === '[' ? t.doc.querySelector(id) : t.doc.getElementById(id)).value;
function kind(t, name, k) { t.tapRegion(name); t.click('#kindH [data-hk="' + k + '"]'); }

(async function () {
  let t, T, r, st = null;

  /* ---------- A. the set-up ---------- */
  t = HS.open({});
  await t.wait(30);
  t.api().open('plate'); await t.wait(30);
  ok(t.errors.length === 0, 'page loads without errors: ' + t.errors.join(' | '));
  ok(!!t.win.FEMHeatUI && !!t.win.FEMHeat && !!t.doc.getElementById('bSHeat'), 'the heat parts are in the page');
  ok(t.hidden('oSHeat') && t.hidden('oSHeatRes') && t.hidden('heatBar') && !t.doc.getElementById('bSHeat').classList.contains('on'), 'nothing of heat shows before it is asked for');
  ok(!t.cfg().heat || !t.cfg().heat.on, 'and it is off');
  t.api().solve(); await solved(t);
  const plain = t.ui().result;
  ok(plain.ok && !plain.th && !plain.heat, 'a solve without heat is as before');
  t.click('#bSHeat'); await t.wait(10);
  ok(t.ui().mode === 'heat' && !t.hidden('oSHeat') && t.ui().result === plain, 'Heat opens its row and leaves the result alone');
  ok(/Tap a named edge or face to heat or cool it/.test(t.text('hSHeat')) && t.hidden('kindH') && t.hidden('bHClear'), 'with a hint and nothing to choose yet');
  t.click('#bHSolve');
  ok(/Nothing heats or cools/.test(toast(t)) && t.ui().mode === 'heat', 'Solve heat with nothing set says so: ' + toast(t));
  t.click('#bHTime'); ok(t.hidden('heatT') && /Nothing heats or cools/.test(toast(t)), 'and so does In time');
  t.tapRegion('Left edge'); await t.wait(10);
  ok(t.ui().sel === 'Left edge' && t.text('selSHeat') === 'Left edge' && !t.hidden('kindH') && t.hidden('valHWrap'), 'a tap picks the edge and offers the kinds');
  ok(t.doc.querySelector('#kindH .on').getAttribute('data-hk') === 'none', 'none is chosen at first');
  t.click('#kindH [data-hk="T"]'); await t.wait(10);
  r = t.cfg().heat;
  ok(r.bc['Left edge'].k === 'T' && r.bc['Left edge'].v === 100 && val(t, 'heatVal') === '100' && /°C/.test(t.text('heatUnit')) && t.hidden('valH2Wrap'), 'Temperature holds it 80 degrees above the start');
  ok(t.ui().result === null && t.ui().mode === 'heat' && t.ui().sel === 'Left edge', 'the old result goes, the row and the choice stay');
  ok(t.doc.getElementById('bSHeat').classList.contains('on') && !t.hidden('bHClear'), 'the chip shows that heat is set');
  ok(JSON.parse(t.win.localStorage.getItem(KEY)).cfg.plate.heat.bc['Left edge'].v === 100, 'and it is kept');
  t.setInput('heatVal', '250,5', 'change');
  ok(t.cfg().heat.bc['Left edge'].v === 250.5, 'a comma reads as a decimal point');
  t.setInput('heatVal', '−40', 'change');
  ok(t.cfg().heat.bc['Left edge'].v === -40, 'a long minus reads as a minus');
  t.setInput('heatVal', '-300', 'change');
  ok(t.cfg().heat.bc['Left edge'].v === -40 && /between/.test(toast(t)) && val(t, 'heatVal') === '-40', 'below absolute zero is refused and the box goes back');
  t.setInput('heatVal', 'abc', 'change');
  ok(t.cfg().heat.bc['Left edge'].v === -40 && val(t, 'heatVal') === '-40', 'so is a word');
  t.setInput('heatVal', '100', 'change');
  kind(t, 'Right edge', 'h'); await t.wait(10);
  r = t.cfg().heat.bc['Right edge'];
  ok(r.k === 'h' && r.v === 25 && r.ta === 20 && !t.hidden('valH2Wrap') && val(t, 'heatTa') === '20' && /W\/m²K/.test(t.text('heatUnit')), 'Fluid takes a film coefficient and the temperature of the fluid');
  t.setInput('heatTa', '10', 'change'); t.setInput('heatVal', '-5', 'change');
  r = t.cfg().heat.bc['Right edge'];
  ok(r.ta === 10 && r.v === 25 && /film coefficient/.test(toast(t)), 'a film coefficient below zero is refused');
  kind(t, 'Front edge', 'q'); await t.wait(10);
  ok(t.cfg().heat.bc['Front edge'].k === 'q' && t.cfg().heat.bc['Front edge'].v === 1000 && /plus in/.test(t.text('heatUnit')), 'Heat flow is in watts, plus in');
  t.frame();
  ok(t.texts.some((s) => /held at 100 °C/.test(s)) && t.texts.some((s) => /fluid at 10/.test(s)) && t.texts.some((s) => /heat in 1,?000 W/.test(s)), 'the picture labels each part: ' + t.texts.filter((s) => /held|fluid|heat/.test(s)).slice(-4).join(' | '));
  t.click('#kindH [data-hk="none"]'); await t.wait(10);
  ok(!t.cfg().heat.bc['Front edge'] && Object.keys(t.cfg().heat.bc).length === 2, 'None takes it off again');
  // the values of the material
  t.click('#bHVals'); await t.wait(10);
  ok(!t.hidden('heatS') && val(t, '[data-hv="k"]') === '45' && val(t, '[data-hv="c"]') === '480' && val(t, '[data-hv="al"]') === '12' && val(t, '[data-hv="t0"]') === '20' && val(t, '[data-hv="tref"]') === '20', 'Heat values opens with the values of steel');
  t.setInput('[data-hv="k"]', '0', 'change');
  ok(t.cfg().heat.k === 45 && /conductivity/i.test(toast(t)) && val(t, '[data-hv="k"]') === '45', 'a conductivity of zero is refused');
  t.setInput('[data-hv="al"]', '11', 'change');
  near(t.cfg().heat.al, 11e-6, 1e-12, 'the expansion is typed in millionths');
  t.setInput('[data-hv="al"]', '12', 'change');
  t.click('#heatS [data-xh]'); ok(t.hidden('heatS') && t.hidden('backdrop'), 'Done closes the sheet');

  /* ---------- B. the temperatures at rest ---------- */
  t.click('#bHSolve'); ok(await solved(t), 'Solve heat finishes');
  r = t.ui().result;
  ok(r.heat && r.ok && t.ui().mode === 'result', 'and shows a heat result');
  // a wall 2 m long, held at 100 on one side and cooled to a fluid at 10 on the other: T2 = Ta + (T1 - Ta) / (1 + h L / k)
  const T2 = 10 + 90 / (1 + 25 * 2 / 45);
  near(r.lo, T2, 1e-6, 'the cooled edge has the temperature of the series of resistances');
  ok(r.hi === 100, 'the held edge its own');
  near(r.qin, 25 * (T2 - 10) * 2 * t.cfg().mats[0].t, 1e-6, 'the heat through it is h A (T2 - Ta)');
  ok(!t.hidden('oSHeatRes') && t.hidden('oSResult') && t.hidden('oSHeat'), 'the heat result row takes the place of the stress row');
  ok(/Temperature 52\.6 to 100 °C/.test(t.text('resHMax')), 'with the range: ' + t.text('resHMax'));
  t.frame();
  ok(t.texts.some((s) => /Temperature/.test(s)) && t.texts.some((s) => /°C/.test(s)), 'the legend is in degrees');
  const mid = t.api().screen((() => { const P = t.ex().model.X; let b = 0, bd = 1e9; for (let i = 0; i < P.length / 3; i++) { const d = Math.hypot(P[3 * i], P[3 * i + 1]); if (d < bd) { bd = d; b = i; } } return b; })());
  t.tapScreen(mid[0], mid[1]); t.frame();
  ok(t.ui().probe >= 0 && t.texts.some((s) => /^7[56]\.\d °C$/.test(s)), 'a tap reads the temperature of a point: ' + t.texts.filter((s) => /°C/.test(s)).slice(-3).join(' | '));
  t.click('#bHDetails'); await t.wait(10);
  let d = t.text('detSBody');
  ok(/Highest temperature100 °C/.test(d) && /Lowest temperature52\.6 °C/.test(d) && /Where the heat goes/.test(d) && /Passed to the fluids/.test(d) && /272 unknown temperatures/.test(d) && /cannot show/.test(d), 'the details: ' + d.slice(0, 160));
  ok(/one temperature through its thickness/.test(d), 'they say what a plate leaves out');
  t.click('#backdrop');
  t.click('#bHBack'); await t.wait(10);
  ok(t.ui().mode === 'heat' && t.ui().result === r && !t.hidden('oSHeat') && t.hidden('oSHeatRes'), 'Heat set-up goes back to the row, the result waits');
  // a change of a value while the result shows solves again
  ok(t.ui().sel === 'Front edge' && !t.hidden('kindH'), 'the part picked last is still picked');
  t.tapRegion('Right edge'); t.setInput('heatTa', '20', 'change'); t.click('#bHSolve'); await solved(t);
  near(t.ui().result.lo, 20 + 80 / (1 + 25 * 2 / 45), 1e-6, 'a warmer fluid, a warmer edge');
  t.click('#bHBack'); t.click('#bHVals'); t.setInput('[data-hv="k"]', '90', 'change'); await t.wait(10);
  ok(t.ui().result === null, 'a new conductivity clears the result from the set-up');
  t.click('#heatS [data-xh]'); t.click('#bHSolve'); await solved(t);
  near(t.ui().result.lo, 20 + 80 / (1 + 25 * 2 / 90), 1e-6, 'twice the conductivity: the answer follows');
  t.click('#bHBack'); t.click('#bHVals'); await t.wait(10); t.setInput('[data-hv="k"]', '45', 'change'); t.click('#heatS [data-xh]'); t.click('#bHSolve'); await solved(t);
  const rest = t.ui().result;

  /* ---------- C. as a load ---------- */
  t.click('#bHStress'); ok(await until(() => !!t.ui().result && !t.ui().result.heat && !t.api().busy()), 'Stress from this solves the stresses');
  r = t.ui().result;
  ok(t.cfg().heat.on === 1 && r.ok && !!r.th && !r.th.even && !r.th.given, 'it switches Use in Solve on');
  near(r.th.lo, rest.lo, 1e-9, 'the load is the resting temperatures');
  ok(r.maxVm > 5 * plain.maxVm, 'and the stresses are far above those of the loads alone: ' + r.maxVm / plain.maxVm);
  ok(/temperatures/.test(toast(t)), 'a line says the temperatures are in: ' + toast(t));
  ok(!t.hidden('oSResult') && t.hidden('oSHeatRes') && t.hidden('bSTime'), 'the stress row is back, without the dynamic In time');
  t.click('#bSDetails'); await t.wait(10); d = t.text('detSBody');
  ok(/Temperatures as a load/.test(d) && /no textbook value/i.test(d), 'the details name the temperature load'); t.click('#backdrop');
  t.click('#bSHeat'); await t.wait(10);
  ok(t.doc.getElementById('tHUse').classList.contains('on') && t.doc.getElementById('tHUse').getAttribute('aria-pressed') === 'true', 'the switch shows on');
  t.click('#tHUse'); await t.wait(10);
  ok(t.cfg().heat.on === 0 && /leaves the temperatures out/.test(toast(t)) && !t.doc.getElementById('tHUse').classList.contains('on'), 'and off again');
  t.api().solve(); await solved(t);
  near(t.ui().result.maxVm, plain.maxVm, 1e-9, 'off, Solve gives the plain answer again');
  ok(!t.ui().result.th && !t.hidden('bSTime'), 'with its In time');
  // an even warming, with nothing set: the plate is held all round, so it is squeezed
  t.click('#bSHeat'); await t.wait(10);
  t.click('#bHClear'); ok(/Tap again/.test(t.text('bHClear')) && Object.keys(t.cfg().heat.bc).length === 2, 'Clear heat asks for a second tap');
  t.click('#bHClear'); await t.wait(10);
  ok(Object.keys(t.cfg().heat.bc).length === 0 && /2 parts/.test(toast(t)) && t.hidden('bHClear') && !t.doc.getElementById('bSHeat').classList.contains('on'), 'the second tap clears it: ' + toast(t));
  t.click('#bHVals'); t.setInput('[data-hv="t0"]', '70', 'change'); t.click('#heatS [data-xh]');
  t.click('#tHUse'); await t.wait(10);
  ok(t.cfg().heat.on === 1 && /70\.0 °C everywhere/.test(toast(t)), 'Use in Solve with nothing set says the structure is evenly warm: ' + toast(t));
  ok(t.doc.getElementById('bSHeat').classList.contains('on'), 'the chip is on for it');
  t.api().solve(); await solved(t);
  r = t.ui().result;
  ok(r.ok && r.th && r.th.even && r.th.lo === 70, 'Solve takes the even temperature');
  t.click('#bSHeat'); t.click('#bHVals'); t.setInput('[data-hv="tref"]', '70', 'change'); t.click('#heatS [data-xh]'); t.api().solve(); await solved(t);
  near(t.ui().result.maxU, plain.maxU, 1e-9, 'built at that temperature, it adds nothing');
  t.click('#bSHeat'); t.click('#bHVals'); t.setInput('[data-hv="tref"]', '20', 'change'); t.setInput('[data-hv="t0"]', '20', 'change'); t.click('#heatS [data-xh]'); t.click('#tHUse');
  ok(t.cfg().heat.on === 0, 'back to the start');

  /* ---------- D. in time, on the page's own thread ---------- */
  kind(t, 'Left edge', 'T'); kind(t, 'Right edge', 'h'); await t.wait(10);
  t.click('#bHSolve'); await solved(t);
  const base = t.ui().result;
  t.tapScreen(mid[0], mid[1]);
  const probe = t.ui().probe;
  t.click('#bHTime2'); await t.wait(10);
  ok(!t.hidden('heatT') && /Working out/.test(t.text('htInfo')) && t.doc.getElementById('htRun').disabled, 'the sheet opens before the plan is worked out');
  ok(await until(() => !t.doc.getElementById('htRun').disabled), 'then the plan arrives');
  ok(/closes about two thirds/.test(t.text('htInfo')) && /200 steps/.test(t.text('htInfo')) && /101 states/.test(t.text('htInfo')), 'the plan: ' + t.text('htInfo'));
  ok(/starts at 20\.0 °C/.test(t.text('htWhat')) && val(t, 'htSteps') === '200' && +val(t, 'htLen') > 0 && t.text('htLenU') === 'days', 'with the start, the steps and a length in days: ' + val(t, 'htLen') + ' ' + t.text('htLenU'));
  const tau = t.win.FEMHeatUI.plan().tau;
  t.setInput('htSteps', '120', 'change'); t.setInput('htLen', '2', 'change');
  ok(t.win.FEMHeatUI.plan().steps === 120 && t.win.FEMHeatUI.plan().len === 2 * 86400 && t.win.FEMHeatUI.plan().tau === tau, 'steps and length can be typed, the settling time is not worked out again');
  t.click('#htRule [data-th="0.5"]'); ok(/Finer/.test(t.text('htRuleHint')) && t.win.FEMHeatUI.opts.theta === 0.5, 'the finer rule can be chosen');
  t.click('#htRule [data-th="1"]');
  t.setInput('htLen', '0', 'change'); t.setInput('htSteps', '200', 'change');
  t.click('#htRun');
  ok(t.hidden('heatT') && t.hidden('backdrop'), 'Run closes the sheet');
  ok(await done(t), 'the run finishes');
  T = run(t);
  ok(t.errors.length === 0, 'no errors during the run: ' + t.errors.join(' | '));
  ok(T.frames === 101 && T.run.steps === 200 && T.base === base && !T.job, '101 states were kept');
  ok(!t.hidden('heatBar') && t.text('hClose') === 'Close' && !t.hidden('hPlay') && !t.hidden('hStress') && !t.hidden('hChart'), 'the bar has Play, Stress now, Chart and Close');
  r = t.ui().result;
  ok(r.heat && !!r.timeNote && /^t = /.test(r.timeTag) && t.ui().mode === 'result', 'the last state is on show');
  ok(Math.abs(r.lo - base.lo) < 0.02 * (base.hi - base.lo) && /At rest|resting answer/.test(toast(t)), 'after five settling times it is close to the resting answer: ' + r.lo + ' vs ' + base.lo + ' / ' + toast(t));
  ok(r.span[0] === 20 && r.span[1] === 100, 'the colors keep one range for the whole run');
  ok(t.hidden('bHStress') && t.hidden('bHTime2') && !t.hidden('oSHeatRes'), 'the result row drops what belongs to the resting answer');
  near(T.run.P[0][200], r.T[probe], 1e-5, 'the tapped point was followed');
  t.setInput('hPos', '10', 'input'); await t.wait(10); t.frame();
  r = t.ui().result;
  ok(r.frame === 10 && r.lo < 30 && r.hi === 100 && /t = /.test(t.text('hNow')) && t.texts.some((s) => /t = /.test(s)), 'the slider shows an early state: ' + t.text('hNow'));
  ok(r.lo >= 20 - 1e-3, 'nothing is colder than the start');
  t.click('#bHDetails'); await t.wait(10); d = t.text('detSBody');
  ok(/into a run in time/.test(d) && !/Where the heat goes/.test(d), 'its details carry the note and leave the balance to the resting answer'); t.click('#backdrop');
  t.click('#hChart'); await t.wait(10); d = t.text('hcBody');
  ok(!t.hidden('heatC') && /Settling time/.test(d) && /backward Euler/.test(d) && /factored once/.test(d) && /The point you tapped/.test(d) && t.doc.querySelectorAll('#hcBody polyline').length === 3, 'the chart: three curves and the run: ' + d.slice(0, 120));
  t.click('#heatC [data-xh]');
  t.click('#hPlay'); ok(t.text('hPlay') === 'Pause', 'Play starts');
  ok(await until(() => t.text('hPlay') === 'Play', 20000) && run(t).at === 100, 'and runs to the end');
  // the stresses of an instant
  t.setInput('hPos', '10', 'input'); await t.wait(10);
  const early = Float64Array.from(run(t).run.frame(10));
  t.click('#hStress'); ok(await until(() => !!t.ui().result && !t.ui().result.heat && !t.api().busy()), 'Stress now solves');
  r = t.ui().result;
  ok(r.ok && r.th && r.th.given && Math.abs(r.th.lo - Math.min.apply(null, early)) < 1e-9 && !run(t) && t.hidden('heatBar'), 'with the temperatures of that instant as the load, and the run is left');
  ok(/that instant/.test(toast(t)) && t.cfg().heat.on === 0, 'it says so, and the switch stays as it was: ' + toast(t));
  const want = t.win.FEMSX.run(t.ex(), t.cfg(), { T: early });
  near(r.maxVm, want.maxVm, 1e-9, 'the same as handing the temperatures to the solver');
  // Close brings the resting answer back; a change leaves the run
  t.click('#bSHeat'); t.click('#bHSolve'); await solved(t); const base2 = t.ui().result;
  t.win.FEMHeatUI.start({ steps: 60 }); ok(await done(t), 'a second run');
  t.click('#hClose'); await t.wait(10);
  ok(t.ui().result === base2 && !run(t) && t.hidden('heatBar') && !t.hidden('bHStress'), 'Close brings the resting answer back as it was');
  t.win.FEMHeatUI.start({ steps: 60 }); await done(t);
  t.api().level(0); ok(await until(() => !run(t) && t.hidden('heatBar')), 'a change of mesh leaves the run');
  await solved(t);
  ok(t.ui().result && t.ui().result.heat && !t.ui().result.timeNote, 'and the temperatures at rest are solved on the new mesh');
  // a run from the set-up, with no resting answer on show
  t.click('#bHBack'); t.tapRegion('Left edge'); t.setInput('heatVal', '200', 'change'); await t.wait(10);
  ok(t.ui().result === null, 'a new value, no result');
  t.win.FEMHeatUI.start({ steps: 40 }); ok(await done(t), 'a run from the set-up');
  ok(t.ui().result.heat && t.ui().result.hi === 200, 'shows its last state');
  t.click('#hClose'); await t.wait(10);
  ok(t.ui().mode === 'heat' && t.ui().result === null && !t.hidden('oSHeat'), 'and Close goes back to the set-up');
  t.setInput('heatVal', '100', 'change');
  // leaving the screen
  t.win.FEMHeatUI.start({ steps: 40 }); await done(t);
  t.click('#bSBack'); await t.wait(10);
  ok(!run(t) && t.hidden('heatBar'), 'leaving the screen leaves the run');
  ok(t.errors.length === 0, 'no errors: ' + t.errors.join(' | '));

  /* ---------- E. a solid, and what is kept ---------- */
  t.api().open('beam'); await t.wait(30);
  ok(!t.cfg().heat || Object.keys(t.cfg().heat.bc || {}).length === 0, 'another example starts without heat');
  t.click('#bSHeat'); await t.wait(10);
  kind(t, 'Built-in end', 'T'); kind(t, 'Free end', 'T'); t.setInput('heatVal', '20', 'change'); await t.wait(10);
  t.click('#bHSolve'); await solved(t);
  r = t.ui().result;
  ok(r.heat && r.hi === 100 && Math.abs(r.lo - 20) < 1e-9, 'a solid between two held ends');
  const P = t.ex().model.X; let lo = 1e9, hi = -1e9, ax = 0; { const s = [[1e9, -1e9], [1e9, -1e9], [1e9, -1e9]]; for (let i = 0; i < P.length; i++) { const c = i % 3; if (P[i] < s[c][0]) s[c][0] = P[i]; if (P[i] > s[c][1]) s[c][1] = P[i]; } for (let c = 1; c < 3; c++) if (s[c][1] - s[c][0] > s[ax][1] - s[ax][0]) ax = c; lo = s[ax][0]; hi = s[ax][1]; }
  let worst = 0; for (let i = 0; i < P.length / 3; i++) worst = Math.max(worst, Math.abs(r.T[i] - (100 - 80 * (P[3 * i + ax] - lo) / (hi - lo))));
  ok(worst < 1e-7, 'the temperature falls in a straight line along it: ' + worst);
  near(r.maxFlux, 45 * 80 / (hi - lo), 1e-6, 'and the heat flow is k dT / L');
  t.click('#bHDetails'); d = t.text('detSBody'); ok(!/through its thickness/.test(d) && /In through the parts held/.test(d), 'the details of a solid'); t.click('#backdrop');
  t.frame();
  const saved = JSON.parse(t.win.localStorage.getItem(KEY));
  ok(saved.cfg.beam.heat && saved.cfg.beam.heat.bc['Free end'].v === 20, 'the set-up is kept with the example');
  t.close();
  t = HS.open({ storage: { [KEY]: JSON.stringify(Object.assign(saved, { open: true })) } });
  await t.wait(40);
  ok(t.ui().on && t.cfg().heat && t.cfg().heat.bc['Built-in end'].v === 100 && t.doc.getElementById('bSHeat').classList.contains('on'), 'and comes back when the page is opened again');
  const bad = JSON.parse(JSON.stringify(saved)); bad.open = true; bad.cfg.beam.heat.k = -1; bad.cfg.beam.heat.bc['Free end'].v = 1e9; bad.cfg.beam.heat.bc['Top'] = { k: 'x', v: 1 }; bad.cfg.beam.heat.bc.Nowhere = { k: 'T', v: 5 };
  t.close();
  t = HS.open({ storage: { [KEY]: JSON.stringify(bad) } });
  await t.wait(40);
  ok(t.ui().on && t.cfg().heat.k === 45 && !t.cfg().heat.bc.Nowhere && !t.cfg().heat.bc.Top && t.cfg().heat.bc['Free end'].v === 20 && t.cfg().heat.bc['Built-in end'].v === 100, 'kept values that make no sense are dropped or put back: ' + JSON.stringify(t.cfg().heat));
  ok(t.errors.length === 0, 'no errors: ' + t.errors.join(' | '));
  t.close();

  /* ---------- F. with a second thread ---------- */
  t = HS.open({ before: (w) => { st = FW.install(w, {}); } });
  await t.wait(30);
  t.api().open('plate'); await t.wait(30);
  t.click('#bSHeat'); kind(t, 'Left edge', 'T'); kind(t, 'Right edge', 'h'); t.setInput('heatTa', '10', 'change'); await t.wait(10);
  t.click('#bHSolve'); ok(await solved(t), 'Solve heat on the second thread');
  r = t.ui().result;
  ok(t.win.FEMBG.can() && st.made === 1 && st.posted.some((p) => p.kind === 'heatS'), 'a worker did it');
  near(r.lo, 10 + 90 / (1 + 25 * 2 / 45), 1e-6, 'with the same answer');
  ok(r.heat && r.qin > 0 && r.fix && r.flux, 'and everything the details need');
  const baseF = r;
  t.click('#bHTime2'); await until(() => !t.doc.getElementById('htRun').disabled);
  t.click('#htRun');
  ok(!t.hidden('heatBar') && t.text('hClose') === 'Stop' && !!run(t) && !!run(t).job && t.hidden('hPlay'), 'the bar is there at once with Stop, and the run is on the second thread');
  ok(await done(t), 'the run finishes');
  T = run(t);
  ok(st.posted.some((p) => p.kind === 'heatTimeS') && !T.job && T.frames === 101 && T.run.frame(100) instanceof Float32Array, 'every kept state arrived from the worker');
  const pg = t.win.FEMSX.heatTime(t.ex(), t.cfg(), { tau: T.run.tau, level: T.run.level, len: T.run.len, steps: 200 }); while (!pg.done) pg.go(50);
  near(T.run.hi[200], pg.hi[200], 1e-12, 'worker and page agree on the end');
  near(T.run.lo[120], pg.lo[120], 1e-12, 'and on the way');
  let same = 0; { const a = T.run.frame(40), b = pg.frame(40); for (let i = 0; i < a.length; i++) same = Math.max(same, Math.abs(a[i] - b[i])); } pg.free();
  ok(same === 0, 'state for state');
  t.click('#hChart'); await t.wait(10); ok(/factored once/.test(t.text('hcBody')) && /MB/.test(t.text('hcBody')), 'the chart names the solver the worker used'); t.click('#heatC [data-xh]');
  t.setInput('hPos', '30', 'input'); await t.wait(10);
  const f30 = Float64Array.from(T.run.frame(30));
  t.click('#hStress'); ok(await until(() => !!t.ui().result && !t.ui().result.heat && !t.api().busy()), 'Stress now on the second thread');
  r = t.ui().result;
  ok(r.ok && r.th && r.th.given && st.posted.filter((p) => p.kind === 'solveS').length === 1 && !run(t), 'the temperatures went with the job: ' + JSON.stringify(st.posted.slice(-1)).slice(0, 160));
  near(r.maxVm, t.win.FEMSX.run(t.ex(), t.cfg(), { T: f30 }).maxVm, 1e-9, 'with the answer of the page');
  // Use in Solve through the worker
  t.click('#bSHeat'); t.click('#tHUse'); t.click('#bSSolve'); ok(await until(() => !!t.ui().result && !!t.ui().result.th && !t.api().busy()), 'Solve with heat on the second thread');
  r = t.ui().result;
  near(r.th.lo, baseF.lo, 1e-9, 'the worker solved the temperatures first');
  near(r.maxVm, t.win.FEMSX.run(t.ex(), t.cfg()).maxVm, 1e-9, 'and the stresses agree with the page');
  t.click('#bSHeat'); t.click('#tHUse');
  // Stop while it runs
  t.api().level(2); await t.wait(30); t.click('#bSHeat'); t.click('#bHSolve'); ok(await solved(t), 'a finer plate');
  t.win.FEMHeatUI.start({ steps: 5000 });
  ok(await until(() => { const q = run(t); return !!q && !q.done && q.run.step() > 0; }, 30000), 'a long run is under way');
  ok(/Running: step/.test(toast(t)), 'it says how far it is: ' + toast(t));
  const ended = st.ended;
  t.click('#hClose'); await t.wait(50);
  ok(!run(t) && t.hidden('heatBar') && st.ended === ended + 1 && !t.win.FEMBG.busy(), 'Stop ends the run and its worker');
  ok(t.ui().result && t.ui().result.heat && !t.ui().result.timeNote, 'and the resting answer is back');
  ok(t.errors.length === 0, 'no errors: ' + t.errors.join(' | '));
  st.closeAll(); t.close();
  // where a worker cannot be made, everything goes on the page
  t = HS.open({ before: (w) => { st = FW.install(w, { mode: 'throw' }); } });
  await t.wait(30);
  t.api().open('plate'); await t.wait(30);
  t.click('#bSHeat'); kind(t, 'Left edge', 'T'); kind(t, 'Right edge', 'h'); await t.wait(10);
  t.click('#bHSolve'); ok(await solved(t) && t.ui().result.heat, 'no worker: heat solves on the page');
  t.win.FEMHeatUI.start({ steps: 50 }); ok(await done(t) && !run(t).job, 'no worker: the run finishes on the page');
  st.closeAll(); t.close();

  console.log(fail ? `\n${fail} FAILED, ${pass} passed` : `\nall ${pass} passed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('ERROR', e && e.stack || e); process.exit(1); });
