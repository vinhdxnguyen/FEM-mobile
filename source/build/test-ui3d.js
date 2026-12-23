// Checks of the 3D floater screen, run on the built page in jsdom with a real canvas behind it.
// usage: NODE_PATH=<folder with jsdom and @napi-rs/canvas>/node_modules node test-ui3d.js [built page]
const { open } = require('./harness3d');
const file = process.argv[2];
let pass = 0, fail = 0;
function ok(name, cond, info) { if (cond) pass++; else { fail++; console.log('FAIL', name, info === undefined ? '' : info); } }
function near(name, a, b, tol) { ok(name, Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), a + ' vs ' + b); }
const O = (o) => Object.assign({ file }, o || {});
function painted(t) {   // how many pixels of the 3D canvas are drawn
  const s = t.surface(), d = s.getContext('2d').getImageData(0, 0, s.width, s.height).data; let n = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
  return n / (s.width * s.height);
}

(async () => {
  // ---------- A. opening, the ready-made case, solve, the result ----------
  let t = open(O());
  await t.wait(40);
  ok('A the 2D app starts as before', !!t.win.FEMSketch && !t.doc.getElementById('app').classList.contains('m3d'));
  ok('A 3D button in the header', t.shown('#pl3') && !t.shown('#tools3') && !t.shown('#opts3') && t.doc.querySelector('#places .on').id === 'pl2');
  ok('A 3D floater in the menu examples', !!t.doc.querySelector('#menu .btnrow #b3Ex'));
  ok('A the floater\'s Parameters holds no list of examples, the menu does', t.doc.querySelectorAll('#model3 [data-ex2], #model3 [data-exo], #model3 [data-ex]').length === 0 && t.doc.querySelector('#model3 .head h2').textContent === 'Parameters');
  t.click('#pl3'); await t.wait(120);
  ok('A 3D screen is open', t.doc.getElementById('app').classList.contains('m3d') && t.shown('#tools3') && t.shown('#opts3') && t.shown('#cv3'));
  ok('A 2D controls are hidden', !t.shown('#tools') && !t.shown('#opts') && !t.shown('#bUndo') && t.doc.querySelector('#places .on').id === 'pl3');
  ok('A title says 3D floater', t.doc.querySelector('#top .brand').textContent === '3D Floater [beam]');
  ok('A thrust case is loaded, held by water springs and three mooring springs', t.S().supports.length === 7 && t.S().supports.filter((q) => q.type === 'moor').map((q) => q.key).join() === 'c1:2,c2:2,c3:2' && t.S().loads.length === 2 && !t.S().gravity);
  const M = t.api().model();
  ok('A model has ten members', M.members.length === 10 && M.nodes.length === 49 && M.elems.length === 51);
  t.frame();
  ok('A the floater is drawn', painted(t) > 0.12 && painted(t) < 0.7, painted(t));
  ok('A view row shows', !t.hidden('o3View') && t.hidden('o3Result'));
  t.click('#b3Solve'); t.ui().anim = 1; t.frame();
  { const vis = (q) => { const e = t.doc.querySelector(q); return !!e && !e.closest('[hidden]'); }; ok('A with a result on screen, Parameters sits in the Solve row', vis('#o3Result [data-par]') && !vis('#b3Params')); t.click('#o3Result [data-par]'); ok('A and opens from there', !t.hidden('model3')); t.click('#model3 [data-x3]'); }
  ok('A solve gives a result', t.ui().mode === 'result' && !!t.ui().result && !t.hidden('o3Result'));
  ok('A bending only is on with water springs', t.ui().elastic === true && /Bending up to [\d.]+ mm/.test(t.text('res3Max')), t.text('res3Max'));
  ok('A water springs sit half way up the pontoons', t.S().supports.filter((q) => q.type === 'water').every((q) => /^c\d:1$/.test(q.key)));
  near('A columns and pontoons bend about 32 mm', t.ui().maxHull * 1e3, 32.21, 0.01);
  near('A the most on screen, on a strut, is about 33 mm', t.ui().maxShown * 1e3, 33.36, 0.01);
  ok('A the strut figure is the largest on screen', Math.abs(t.ui().maxStrut - t.ui().maxShown) < 1e-12 && t.ui().maxStrut > t.ui().maxHull);
  near('A largest on the beam axes 32.8 mm', t.ui().maxNodeDisp * 1e3, 32.78, 0.01);
  ok('A scale shown ×200', t.text('res3Scale') === 'shown ×200', t.text('res3Scale'));
  const mf = t.ui().result.memberForces, strut = M.members.filter((m) => m.type === 'strut').map((m) => mf[m.id].N / 1e6);
  near('A strut 1 tension 4.9 MN', strut[0], 4.93, 0.01); near('A strut 2 compression', strut[1], -2.43, 0.02); near('A strut 3 the same', strut[2], strut[1], 1e-6);
  near('A horizontal reaction equals the thrust', t.ui().result.sums.r[0], -2.5e6, 1e-6);
  ok('A each mooring spring takes a third of it', t.ui().result.reactions.filter((q) => Math.abs(q.r[0]) > 1).length === 3 && t.ui().result.reactions.every((q) => Math.abs(q.r[0]) < 1 || Math.abs(q.r[0] / 1e6 + 0.8333) < 1e-3));
  near('A centre column carries no axial force from the tilt', mf[M.members[0].id].N / 1e6, 0, 0.01);
  ok('A nothing near yield, no warning', mf[M.members.find((m) => m.key === 'strut0').id].sig < 150e6 && t.doc.getElementById('toast3').hidden);
  t.click('#b3ScaleUp'); ok('A scale steps up', t.ui().scale === 500 && t.text('res3Scale') === 'shown ×500');
  t.click('#b3ScaleDown'); t.click('#b3ScaleDown'); ok('A scale steps down', t.ui().scale === 100);
  t.click('#b3Details');
  const det = t.doc.getElementById('det3Body').textContent;
  ok('A details sheet opens', !t.hidden('details3') && !t.hidden('backdrop'));
  ok('A details list members, struts and reactions', /Pontoon/.test(det) && /Euler buckling load/.test(det) && /Sum of reactions/.test(det) && /cannot show/.test(det));
  ok('A details give the float motion at the tower base', /tilts 4\.\d+°, and the tower base moves 35\.\d+ m sideways and stays at its height/.test(det) && !/e-\d/.test(det.slice(0, 900)), det.slice(0, 600));
  ok('A details say what the bending is measured from and that the tilt is rough', /one rigid body/.test(det) && /Take the tilt as rough/.test(det) && /likely larger/.test(det));
  ok('A no fixing moment table without a clamp', !/Fixing moment/.test(det));
  t.click('#details3 [data-x3]'); ok('A details close', t.hidden('details3') && t.hidden('backdrop'));
  t.click('#t3Elastic'); t.ui().anim = 1; t.frame();
  ok('A with the float motion', t.ui().elastic === false && /Largest movement [\d,]+ mm/.test(t.text('res3Max')) && t.ui().maxShown > 4, t.text('res3Max'));
  ok('A scale drops to life size', t.ui().scale === 1);
  t.click('#b3Replay'); await t.wait(60); ok('A replay runs', t.ui().anim > 0);
  // the result picker: movement or the stress in the member walls
  const sel = t.doc.getElementById('res3Field');
  ok('A2 the result picker sits in the result row', !!sel && sel.closest('#o3Result') && sel.options.length === 9 && sel.querySelectorAll('optgroup option').length === 8 && sel.value === 'u', sel && sel.options.length);
  const msig = Math.max(...Object.values(t.ui().result.memberForces).map((q) => q.sig));
  t.setInput('res3Field', 'vm', 'change'); t.frame();
  ok('A2 von Mises colors the hull', t.ui().field === 'vm' && !!t.ui().ss && /^von Mises up to [\d.]+ MPa$/.test(t.text('res3Max')), t.text('res3Max'));
  near('A2 von Mises peak is the largest member stress', t.ui().ss.hi, msig, 0.03);
  ok('A2 colors stay on the scale', Array.from(t.ui().ss.v).every((v) => isFinite(v) && v >= 0));
  t.setInput('res3Field', 'xx', 'change'); t.frame();
  const sx = t.ui().ss;
  ok('A2 σxx shows its range, signed', /^σxx -[\d.]+ to [\d.]+ MPa$/.test(t.text('res3Max')) && sx.lo < 0 && sx.hi > 0, t.text('res3Max'));
  near('A2 the largest σxx size is the largest member stress', Math.max(-sx.lo, sx.hi), msig, 0.03);
  t.setInput('res3Field', 'tau', 'change'); t.frame();
  ok('A2 τ is a size and smaller than σxx', /^τ up to [\d.]+ MPa$/.test(t.text('res3Max')) && t.ui().ss.lo >= 0 && t.ui().ss.hi < msig, t.text('res3Max'));
  t.setInput('res3Field', 'p1', 'change'); const p1 = t.ui().ss; t.setInput('res3Field', 'p3', 'change'); const p3 = t.ui().ss;
  ok('A2 σ1 is never below zero and σ3 never above', p1.lo >= -1e-6 && p3.hi <= 1e-6 && /^σ3 -[\d.]+ to [\d.]+ MPa$/.test(t.text('res3Max')), t.text('res3Max'));
  ['yy', 'zz', 'yz'].forEach((id) => {
    t.setInput('res3Field', id, 'change');
    ok('A2 ' + id + ' cannot arise in a beam and says why', t.ui().field === 'p3' && sel.value === 'p3' && /is zero here/.test(t.text('toast3')) && !t.doc.getElementById('toast3').hidden, t.text('toast3'));
  });
  t.frame(); t.tapNode('c0:6'); ok('A2 tapping a point gives its stress', /σ3 -?[\d.e-]+ MPa round the wall here/.test(t.text('toast3')), t.text('toast3'));
  t.click('#b3Details');
  ok('A2 details list the stress results', /Stress in the member walls/.test(t.text('det3Body')) && /zero in beam theory/.test(t.text('det3Body')) && t.doc.querySelectorAll('#det3Body table')[1].rows.length === 9, t.text('det3Body').slice(0, 200));
  t.click('#details3 [data-x3]');
  t.click('#t3Elastic'); t.frame(); ok('A2 bending only keeps the stress pick', t.ui().field === 'p3' && /σ3/.test(t.text('res3Max')));
  t.click('#t3Elastic');
  t.setInput('res3Field', 'u', 'change'); t.frame();
  ok('A2 back to movement', t.ui().field === 'u' && !t.ui().ss && /Largest movement [\d,]+ mm/.test(t.text('res3Max')), t.text('res3Max'));
  ok('A no errors', t.errors.length === 0, t.errors);

  // ---------- B. turning, zooming, picking ----------
  t.click('#tools3 [data-m3="view"]'); await t.wait(30);
  const az0 = t.cam().az, el0 = t.cam().el, s0 = t.cam().s;
  t.drag([200, 300], [120, 260]);
  ok('B one finger turns the model', Math.abs(t.cam().az - az0) > 0.5 && Math.abs(t.cam().el - el0) > 0.2);
  t.pinch([150, 300], [250, 300], [100, 300], [300, 300]);
  near('B two fingers zoom', t.cam().s / s0, 2, 0.02);
  t.pinch([100, 300], [300, 300], [140, 340], [340, 340]);
  near('B two fingers move without zoom', t.cam().s / s0, 2, 0.02);
  t.click('#b3Fit'); near('B fit brings the view back', t.cam().s, s0, 1e-6); near('B fit resets the angle', t.cam().az, az0, 1e-9);
  t.frame(); t.tapNode('c0:6'); ok('B tapping a point names it', /Top of the centre column|centre column/i.test(t.text('toast3')), t.text('toast3'));
  ok('B result stays after turning', !!t.ui().result);

  // ---------- C. supports ----------
  t.click('#b3Params'); ok('C model sheet opens', !t.hidden('model3'));
  t.click('#model3 [data-c3="empty"]'); ok('C empty case', t.S().supports.length === 0 && t.S().loads.length === 0 && t.hidden('model3') && !t.ui().result);
  t.click('#b3Solve'); ok('C solve without supports is refused', t.ui().mode !== 'result' && /support/i.test(t.text('toast3')), t.text('toast3'));
  t.click('#tools3 [data-m3="support"]'); ok('C support row', !t.hidden('o3Support') && t.doc.querySelector('[data-s3="pin"]').classList.contains('on'));
  t.tapNode('c1:0'); ok('C pin added', t.S().supports.length === 1 && t.S().supports[0].key === 'c1:0' && t.S().supports[0].type === 'pin');
  t.tapNode('c1:0'); ok('C a double tap does not undo the first tap', t.S().supports.length === 1);
  t.ui().lastAdd.t -= 2000; t.tapNode('c1:0'); ok('C a later second tap removes it', t.S().supports.length === 0);
  t.click('[data-s3="water"]'); t.tapNode('p0:1'); ok('C water spring refused on a pontoon', t.S().supports.length === 0 && /column/.test(t.text('toast3')));
  t.tapNode('c2:3'); ok('C water spring goes on that column half way up the pontoons', t.S().supports.length === 1 && t.S().supports[0].key === 'c2:1' && t.S().supports[0].type === 'water' && /pontoon level\.$/.test(t.text('toast3')), t.text('toast3'));
  t.tapNode('c0:0'); t.tapNode('c1:6'); t.tapNode('c3:3');
  ok('C four water springs', t.S().supports.filter((q) => q.type === 'water').length === 4);
  t.click('#tools3 [data-m3="load"]'); t.setInput('load3Val', 3); t.click('[data-d3="2-"]'); t.tapNode('c0:6');
  ok('C force added', t.S().loads.length === 1 && t.S().loads[0].val === -3 && t.S().loads[0].axis === 2 && t.S().loads[0].kind === 'F');
  t.click('#b3Solve'); ok('C water springs alone are refused with a hint', t.ui().mode !== 'result' && /Sideways hold/.test(t.text('toast3')), t.text('toast3'));
  t.click('#tools3 [data-m3="support"]'); t.click('[data-s3="hold"]'); t.tapNode('c1:2');
  t.click('#b3Solve'); ok('C with a sideways hold it solves', t.ui().mode === 'result');
  near('C springs carry the 3 MN', t.ui().result.sums.r[2], 3e6, 1e-6);
  ok('C no errors', t.errors.length === 0, t.errors);

  // ---------- D. loads and erase ----------
  t.click('#tools3 [data-m3="load"]');
  ok('D result is kept until something changes', !!t.ui().result);
  t.click('[data-k3="M"]'); ok('D moment unit', t.text('load3Unit') === 'MN·m');
  t.setInput('load3Val', 50); t.click('[data-d3="1+"]'); t.tapNode('c0:6');
  ok('D moment added and result cleared', t.S().loads.length === 2 && t.S().loads[1].kind === 'M' && t.S().loads[1].axis === 1 && t.S().loads[1].val === 50 && !t.ui().result);
  t.tapNode('c0:6'); ok('D same load again replaces', t.S().loads.length === 2);
  t.click('[data-k3="q"]'); ok('D line load unit', t.text('load3Unit') === 'kN/m');
  t.setInput('load3Val', 80); t.click('[data-d3="2-"]'); t.frame();
  const a = t.nodeXY('p1:1'), b = t.nodeXY('p1:2'); t.tapScreen((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
  ok('D line load on a pontoon', t.S().dloads.length === 1 && t.S().dloads[0].member === 'pon1' && t.S().dloads[0].val === -80, JSON.stringify(t.S().dloads));
  t.setInput('load3Val', ''); t.tapNode('c2:6'); ok('D empty value is refused', t.S().dloads.length === 1 && /value/.test(t.text('toast3')));
  t.click('#t3Grav'); ok('D steel weight on', t.S().gravity === true && t.doc.getElementById('t3Grav').classList.contains('on'));
  t.frame(); ok('D drawn with loads', painted(t) > 0.12);
  t.click('#b3Solve'); ok('D solves with all load kinds', t.ui().mode === 'result');
  const r = t.ui().result, pon = t.api().model().members.find((m) => m.key === 'pon1');
  const Lp = Math.hypot(pon.r2[0] - pon.r1[0], pon.r2[1] - pon.r1[1], pon.r2[2] - pon.r1[2]);
  ok('D loads sum is finite', isFinite(r.sums.f[2]) && r.sums.f[2] < -3e6);
  near('D vertical balance', r.sums.r[2], -r.sums.f[2], 1e-6);
  t.click('#tools3 [data-m3="erase"]'); t.tapNode('c0:6'); ok('D erase removes the loads on a point', t.S().loads.length === 0 && t.S().supports.length === 5);
  t.tapNode('c1:2'); ok('D erase removes a support', t.S().supports.length === 4);
  t.frame(); t.tapScreen((a[0] + b[0]) / 2, (a[1] + b[1]) / 2); ok('D erase removes a line load', t.S().dloads.length === 0);
  t.click('#b3ClearAll'); ok('D remove all asks for a second tap', t.S().supports.length === 4 && /again/.test(t.text('b3ClearAll')), t.text('b3ClearAll'));
  t.click('#b3ClearAll'); ok('D remove all', t.S().supports.length === 0 && !t.S().gravity && t.text('b3ClearAll') === 'Remove all');
  t.click('#b3ClearAll'); ok('D nothing left to remove', /nothing to remove/.test(t.text('toast3')) && t.text('b3ClearAll') === 'Remove all');
  ok('D no errors', t.errors.length === 0, t.errors);

  // ---------- E. the second case, and the values of the model ----------
  t.click('#b3Params'); t.click('#model3 [data-c3="blocks"]');
  ok('E keel block case', t.S().supports.length === 4 && t.S().gravity === true && t.S().loads.length === 0);
  t.click('#b3Solve'); ok('E solves', t.ui().mode === 'result' && t.ui().elastic === false);
  const W = t.api().FEM3.steelMass(t.api().model()) * 9.81;
  near('E blocks carry the steel weight', t.ui().result.sums.r[2], W, 1e-6); near('E steel weight 38.8 MN', W / 1e6, 38.83, 0.005);
  near('E no sideways reaction', Math.abs(t.ui().result.sums.r[0]) + Math.abs(t.ui().result.sums.r[1]), 0, 1);
  const sag0 = t.ui().maxNodeDisp;
  t.click('#b3Params');
  const grpT = (g) => { t.click('#model3 [data-g3="' + g + '"]'); return t.doc.getElementById('in3T').value; };
  const setG = (g, id, v) => { t.click('#model3 [data-g3="' + g + '"]'); t.setInput(id, v, 'change'); };
  ok('E sheet opens on the centre column', t.ui().grp === 'cc' && t.doc.querySelector('#model3 [data-g3="cc"]').classList.contains('on') && t.hidden('f3Strut') && !t.hidden('in3Inside') && t.hidden('own3'));
  ok('E sheet shows the values', grpT('cc') === '50' && grpT('oc') === '50' && grpT('pon') === '50' && grpT('st') === '25' && /3,958 t/.test(t.text('m3Mass')) && /Published hull steel mass: 3,914 t/.test(t.text('m3Mass')), t.text('m3Mass'));
  ok('E the strut group shows how the struts work and no insides', !t.hidden('f3Strut') && t.hidden('in3Inside') && t.doc.getElementById('sel3Strut').value === 'beam');
  t.click('#model3 [data-g3="cc"]');
  ok('E published and assumed are tagged', t.doc.querySelectorAll('#model3 .tag3.a').length >= 8 && t.doc.querySelectorAll('#model3 .tag3:not(.a)').length >= 3);
  const res0 = t.ui().result;
  setG('cc', 'in3T', 40); setG('oc', 'in3T', 40); setG('pon', 'in3T', 40);
  ok('E thinner wall changes the mass and solves again', t.S().opts.g.cc.t === 40 && t.S().opts.g.oc.t === 40 && t.S().opts.g.pon.t === 40 && t.S().opts.g.st.t === 25 && t.ui().mode === 'result' && !!t.ui().result && t.ui().result !== res0 && /3,1\d\d t/.test(t.text('m3Mass')), t.text('m3Mass'));
  t.setInput('in3T', 0, 'change'); ok('E a zero wall is refused', t.S().opts.g.pon.t === 40 && t.doc.getElementById('in3T').value === '40' && /between 5 and 500/.test(t.text('toast3')), t.text('toast3'));
  t.click('#model3 [data-x3]'); t.click('#b3Solve');
  ok('E thinner wall sags more under its own weight per unit stiffness', t.ui().mode === 'result' && t.ui().maxNodeDisp > 0 && Math.abs(t.ui().maxNodeDisp / sag0 - 1) < 0.2);
  t.click('#b3Params'); setG('st', 'sel3Strut', 'off');
  ok('E struts can be left out', t.S().opts.strut === 'off' && t.api().model().members.length === 7 && t.S().supports.length === 4);
  t.click('#b3Reset'); ok('E starting values come back', t.S().opts.g.cc.t === 50 && t.S().opts.g.pon.t === 50 && t.S().opts.strut === 'beam' && t.api().model().members.length === 10 && t.doc.getElementById('sel3Strut').value === 'beam');
  t.click('#model3 [data-x3]');
  ok('E no errors', t.errors.length === 0, t.errors);

  // ---------- F. vibration modes ----------
  t.click('#b3Modes'); await t.wait(1500);
  ok('F modes are shown', t.ui().mode === 'modes' && !t.hidden('o3Modes') && !!t.ui().modes, t.text('toast3'));
  ok('F first mode 2.58 Hz with E 200 GPa (2.62 at 210, as the reviewer found)', /Mode 1 of \d+: 2\.58 Hz/.test(t.text('res3Mode')), t.text('res3Mode'));
  ok('F free-body motions are left out', t.ui().modes.nRigid === 6 && t.ui().modes.list.every((q) => q.f > 1));
  t.click('#b3ModeNext'); ok('F next mode', t.ui().modeIx === 1 && /Mode 2 of/.test(t.text('res3Mode')));
  t.click('#b3ModePrev'); t.click('#b3ModePrev'); ok('F previous wraps round', t.ui().modeIx === t.ui().modes.list.length - 1);
  t.click('#b3AmpUp'); ok('F larger swing', t.ui().amp === 2 && t.text('res3Amp') === 'swing ×2');
  t.frame(); ok('F mode shape is drawn', painted(t) > 0.12);
  // twenty modes, worked out with every strut piece cut in two; the model on screen keeps its 51 elements
  const ML = t.ui().modes;
  ok('F twenty modes of the free hull', ML.list.length === 20 && /Mode \d+ of 20: /.test(t.text('res3Mode')) && t.api().model().elems.length === 51, ML.list.length + ' | ' + t.text('res3Mode'));
  ok('F the finer struts show in the second strut family: 9.13 Hz, not 9.19', Math.abs(ML.list[14].f - 9.131) < 0.005 && Math.abs(ML.list[9].f - 4.521) < 0.002, ML.list[14].f + ' ' + ML.list[9].f);
  ok('F every mode has a peak and a modal mass below the steel mass', ML.list.every((q) => q.peak > 0 && q.mm > 0 && q.mm < ML.mass && Math.abs(q.peak * q.peak * q.mm - 1) < 1e-12), ML.list.map((q) => (100 * q.mm / ML.mass).toFixed(1)).join(' '));
  ok('F struts-only modes carry about 1 % of the mass, hull modes far more', ML.list.every((q) => q.local ? q.mm / ML.mass < 0.02 : q.mm / ML.mass > 0.04), ML.list.map((q) => (q.local ? 's' : 'h') + (100 * q.mm / ML.mass).toFixed(1)).join(' '));
  // the peak by another route: the modal mass of the shape on screen, summed element by element from translation alone (no turning inertia), gives the largest node movement at unit modal mass;
  // times the surface factor that must be the peak shown. Turning inertia is a small share of a whole-hull mode, so 10 % is a wide enough margin to catch a wrong factor.
  {
    const F3 = t.api().FEM3, Mo = t.api().model(), q0 = ML.list[0], U = q0.shape;
    let mmU = 0, nodeMax = 0;
    F3.prep(Mo).forEach((p) => {
      const rhoE = (p.sec.rho || Mo.rho) * (p.el.mk === undefined ? 1 : p.el.mk), a = p.dof.slice(0, 3).map((d) => U[d]), b = p.dof.slice(6, 9).map((d) => U[d]);
      mmU += rhoE * p.sec.A * p.L / 3 * (a[0] * a[0] + a[1] * a[1] + a[2] * a[2] + a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + b[0] * b[0] + b[1] * b[1] + b[2] * b[2]);
    });
    for (let i = 0; i < Mo.nodes.length; i++) nodeMax = Math.max(nodeMax, Math.hypot(U[6 * i], U[6 * i + 1], U[6 * i + 2]));
    const byHand = q0.skinMax / Math.sqrt(mmU);
    ok('F peak of the first mode agrees with a modal mass summed by hand from the shape on screen', !q0.local && Math.abs(q0.peak / byHand - 1) < 0.1 && q0.skinMax >= nodeMax * 0.999, `shown ${q0.peak.toExponential(4)}, by hand ${byHand.toExponential(4)}, surface factor ${q0.skinMax.toFixed(4)}, node max ${nodeMax.toFixed(4)}`);
  }
  // the color scale ends at the calculated peak of the mode on screen
  t.api().ui.modeIx = 0; t.click('#b3ModeNext'); t.click('#b3ModePrev'); t.texts.length = 0; t.frame();
  const pk0 = ML.list[0].peak, pkTxt = String(+pk0.toPrecision(3)) + ' /\u221akg';
  ok('F color scale runs from 0 to the peak at unit modal mass', t.texts.includes(pkTxt) && !t.texts.includes('most') && pk0 > 5e-4 && pk0 < 5e-3, pkTxt + ' in ' + t.texts.slice(-8).join(' | '));
  t.click('#b3ModeList'); ok('F mode list', !t.hidden('details3') && /free in the air/.test(t.doc.getElementById('det3Body').textContent) && t.text('det3Title') === 'Vibration modes');
  const rows3 = t.doc.querySelectorAll('#det3Body tr[data-mi3]');
  ok('F twenty rows with peak and modal mass, and the list explains them', rows3.length === 20 && rows3[0].children.length === 6 && rows3[0].children[3].textContent === String(+pk0.toPrecision(3)) && / %$/.test(rows3[0].children[4].textContent) && /unit modal mass/.test(t.doc.getElementById('det3Body').textContent), rows3[0].textContent);
  t.click(rows3[9].querySelector('td'));
  ok('F tapping a row shows that mode', t.hidden('details3') && t.ui().modeIx === 9 && /Mode 10 of 20: 4\.52 Hz/.test(t.text('res3Mode')), t.text('res3Mode'));
  t.click('#b3ModeList');
  t.click('#details3 [data-x3]');
  t.click('#tools3 [data-m3="view"]'); t.click('#b3Modes'); ok('F modes come back without a new run', t.ui().mode === 'modes');
  ok('F no errors', t.errors.length === 0, t.errors);

  // ---------- G. back to 2D, and what is remembered ----------
  t.click('#tools3 [data-m3="view"]'); t.click('#t3Mesh'); ok('G beam model view on', t.S().mesh === true); t.frame();
  const saved2d = t.win.localStorage.getItem('femmobile.v1');
  t.click('#pl2'); await t.wait(40);
  ok('G back in the 2D sketch', !t.doc.getElementById('app').classList.contains('m3d') && t.shown('#tools') && !t.shown('#tools3') && t.doc.querySelector('#places .on').id === 'pl2');
  ok('G title is back', t.doc.querySelector('#top .brand').textContent !== '3D Floater [beam]');
  ok('G the 2D drawing is untouched', t.win.localStorage.getItem('femmobile.v1') === saved2d);
  t.click('#bMenu'); ok('G 2D menu opens', !t.hidden('menu'));
  t.click('#b3Ex'); await t.wait(60);
  ok('G menu entry opens the floater, closes the menu and asks which case to start with', t.doc.getElementById('app').classList.contains('m3d') && t.hidden('menu') && !t.hidden('model3') && !t.hidden('m3Ask') && !t.hidden('backdrop') && t.doc.querySelectorAll('#model3 [data-c3]').length === 4 && t.doc.querySelector('#model3 h2').textContent === 'Parameters');
  t.click('#model3 [data-x3]'); ok('G Done there keeps the case it had', t.hidden('model3') && t.hidden('backdrop'));
  const store = { 'femmobile3d.v1': t.win.localStorage.getItem('femmobile3d.v1') };
  ok('G state is saved', /"open":true/.test(store['femmobile3d.v1']) && /"mesh":true/.test(store['femmobile3d.v1']));
  ok('G no errors', t.errors.length === 0, t.errors);
  t.close();

  t = open(O({ storage: store })); await t.wait(120);
  ok('G reopens in 3D with the saved case', t.doc.getElementById('app').classList.contains('m3d') && t.S().supports.length === 4 && t.S().gravity === true && t.S().mesh === true);
  t.win.FEMSketch3D.askCase(); ok('G the question of the case to start with has the four ready-made cases', !t.hidden('model3') && !t.hidden('m3Ask') && t.doc.querySelectorAll('#model3 [data-c3]').length === 4);
  t.click('#model3 [data-c3="empty"]'); if (!t.hidden('model3')) t.click('#model3 [data-c3="empty"]');   // a set-up of its own asks for a second tap
  ok('G a tap on No supports or loads starts with none and closes the question', t.hidden('model3') && t.hidden('backdrop') && t.S().supports.length === 0 && t.S().loads.length === 0);
  t.win.FEMSketch3D.askCase(); t.click('#model3 [data-c3="thrust"]');
  ok('G and a tap on Thrust, afloat sets that case up', t.hidden('model3') && t.S().supports.length === 7 && t.S().loads.length === 2);
  ok('G no errors after reopening', t.errors.length === 0, t.errors);
  t.close();

  t = open(O({ storage: { 'femmobile3d.v1': '{"v":1,"open":true,"opts":{"tHull":"x","E":-5},"supports":[{"key":"zz:9","type":"pin"},{"key":"c1:0","type":"bad"},{"key":"c2:0","type":"pin"}],"loads":[{"key":"c0:6","kind":"F","axis":7,"val":1},{"key":"c0:6","kind":"F","axis":0,"val":"abc"}],"dloads":"no","az":"q"}' } }));
  await t.wait(120);
  ok('G damaged saved state is cleaned', t.S().opts.g.cc.t === 50 && t.S().opts.g.cc.E === 200 && t.S().opts.g.cc.mat === 'steel' && t.S().opts.strut === 'beam' && t.S().clip.on === false && t.S().supports.length === 1 && t.S().loads.length === 0 && t.errors.length === 0, JSON.stringify(t.S()) + t.errors);
  t.close();

  t = open(O({ storage: { 'femmobile3d.v1': 'not json' }, hash: '#floater', dark: true })); await t.wait(120);
  ok('G link ending in #floater opens the 3D screen', t.doc.getElementById('app').classList.contains('m3d') && t.S().supports.length === 7);
  t.frame(); ok('G drawn in dark mode', painted(t) > 0.12 && t.errors.length === 0, t.errors);
  t.close();

  // ---------- H. a wide screen and a small one ----------
  t = open(O({ w: 844, h: 300, dpr: 3, hash: '#floater' })); await t.wait(120);
  const bf = t.api().buffers();
  ok('H landscape buffer stays within the limit', bf.bw * bf.bh <= 770000 && bf.rs >= 1 && bf.rs <= 2, bf.bw + 'x' + bf.bh);
  t.frame(); ok('H drawn in landscape', painted(t) > 0.05);
  t.click('#b3Solve'); t.ui().anim = 1; t.frame(); ok('H solves in landscape', t.ui().mode === 'result' && t.errors.length === 0, t.errors);
  t.close();

  // ---------- I. points raised by the independent review of the screen ----------
  t = open(O({ hash: '#floater' })); await t.wait(120);
  const ovs = t.surface('ov3');
  ok('I labels are on their own sharp layer', !!ovs && ovs.width === 390 * 2 && ovs.height === 560 * 2 && t.surface().width < ovs.width, ovs && ovs.width + 'x' + ovs.height);
  ok('I messages sit outside the drawing area, above the sheets', t.doc.getElementById('toast3').parentNode === t.doc.body && t.doc.getElementById('toast3').getAttribute('role') === 'status');
  // a value still being typed is not lost or mixed up when the kind of load changes
  t.click('#tools3 [data-m3="load"]');
  const inp = t.doc.getElementById('load3Val'); inp.focus(); t.setInput('load3Val', 7);
  t.click('[data-k3="M"]'); ok('I switching to Moment shows the moment value, not the typed force', inp.value === '100' && t.ui().val.F === 7 && t.doc.activeElement !== inp, inp.value);
  t.click('[data-k3="F"]'); ok('I the typed force is kept', inp.value === '7');
  // after a pinch the finger that stays down does nothing
  t.click('#tools3 [data-m3="view"]');
  let azA = t.cam().az;
  t.rawEv('pointerdown', 1, 150, 300); t.rawEv('pointerdown', 2, 250, 300); t.rawEv('pointermove', 2, 270, 300); t.rawEv('pointerup', 2, 270, 300);
  t.rawEv('pointermove', 1, 60, 250); t.rawEv('pointermove', 1, 20, 220);
  ok('I the finger left over after a pinch does not turn the model', t.cam().az === azA);
  t.rawEv('pointerup', 1, 20, 220);
  t.drag([200, 300], [140, 300]); ok('I the next single finger turns again', Math.abs(t.cam().az - azA) > 0.3);
  // a touch whose end never arrived does not turn the next touch into a pinch
  t.click('#b3Fit'); azA = t.cam().az; const sA = t.cam().s;
  t.rawEv('pointerdown', 7, 100, 100);
  t.rawEv('pointerdown', 8, 200, 300, { primary: true }); for (let i = 1; i <= 6; i++) t.rawEv('pointermove', 8, 200 - 12 * i, 300); t.rawEv('pointerup', 8, 128, 300);
  ok('I a lost finger is forgotten at the next touch', t.cam().s === sA && Math.abs(t.cam().az - azA) > 0.3);
  // the right mouse button does not place anything
  t.click('#tools3 [data-m3="support"]'); t.frame(); const pr = t.nodeXY('c2:0'), nSup = t.S().supports.length;
  t.rawEv('pointerdown', 9, pr[0], pr[1], { button: 2, ptype: 'mouse' }); t.rawEv('pointerup', 9, pr[0], pr[1], { button: 2, ptype: 'mouse' });
  ok('I a right click places nothing', t.S().supports.length === nSup);
  // turning the phone: the picture is redrawn at once and fitted again, unless the view was set by hand
  t.click('#tools3 [data-m3="view"]'); t.click('#b3Fit'); const sFit = t.cam().s;
  t.resizeTo(760, 330);
  ok('I redrawn at once after the screen changes', painted(t) > 0.03, painted(t));
  ok('I fitted again after turning', t.cam().s < sFit && t.cam().auto === true && Math.abs(t.cam().ox - 380) < 60, t.cam().s + ' ' + sFit + ' ' + t.cam().ox);
  t.pinch([300, 160], [400, 160], [250, 160], [450, 160]); const sZoom = t.cam().s;
  t.resizeTo(390, 560);
  ok('I a view set by hand is kept when the screen changes', t.cam().s === sZoom && t.cam().auto === false);
  t.click('#b3Fit'); near('I fit comes back to the portrait size', t.cam().s, sFit, 1e-6);
  // a line load goes on the member that is seen under the finger
  t.click('#b3Params'); t.click('#model3 [data-c3="empty"]');
  t.click('#tools3 [data-m3="load"]'); t.click('[data-k3="q"]'); t.setInput('load3Val', 10); t.frame();
  const pc = t.nodeXY('c2:5'); t.tapScreen(pc[0] + 4 * t.cam().s, pc[1]);
  ok('I a tap on the side of a column, off its axis, picks that column', t.S().dloads.length === 1 && t.S().dloads[0].member === 'col2', JSON.stringify(t.S().dloads));
  t.frame(); const ps = t.nodeXY('s2:2'); t.tapScreen(ps[0] + 4, ps[1] + 4);
  ok('I a tap close to a thin strut picks the strut', t.S().dloads.length === 2 && t.S().dloads[1].member === 'strut2', JSON.stringify(t.S().dloads));
  // a ready-made case does not silently replace your own set-up
  t.click('#b3Params'); t.click('#model3 [data-c3="blocks"]');
  ok('I a case over your own set-up asks for a second tap', t.S().dloads.length === 2 && !t.hidden('model3') && /again/.test(t.doc.querySelector('#model3 [data-c3="blocks"]').textContent));
  t.click('#model3 [data-c3="blocks"]'); ok('I the second tap loads the case', t.S().dloads.length === 0 && t.S().supports.length === 4 && t.hidden('model3'));
  // loads on the struts go with the struts, and you are told
  t.click('#tools3 [data-m3="load"]'); t.click('[data-k3="F"]'); t.setInput('load3Val', 1); t.tapNode('s0:2');
  ok('I a force on a strut', t.S().loads.length === 1 && t.S().loads[0].key === 's0:2');
  t.click('#b3Solve'); ok('I solved before the change', t.ui().mode === 'result');
  t.click('#b3Params'); setG('st', 'sel3Strut', 'off');
  ok('I leaving the struts out removes that force and says so', t.S().loads.length === 0 && t.api().model().members.length === 7);
  ok('I and the result on screen is worked out again', t.ui().mode === 'result' && !!t.ui().result && t.ui().result.nElems < 51, t.text('toast3'));
  ok('I the toast says the strut force went', /removed/.test(t.text('toast3')), t.text('toast3'));
  setG('st', 'sel3Strut', 'beam');
  // E and G stay those of a real material
  setG('cc', 'sel3Mat', 'own');
  ok('I own values start from steel and show their fields', t.S().opts.g.cc.mat === 'own' && !t.hidden('own3') && t.doc.getElementById('in3E').value === '200' && t.doc.getElementById('in3Rho').value === '7850' && t.doc.getElementById('in3Fy').value === '355');
  t.setInput('in3G', 30, 'change'); ok('I a G outside E/3 to E/2 is refused', t.S().opts.g.cc.G === 79.3 && t.doc.getElementById('in3G').value === '79.3' && /E\/3/.test(t.text('toast3')), t.text('toast3'));
  t.setInput('in3E', 70, 'change'); ok('I G follows a new E', t.S().opts.g.cc.E === 70 && Math.abs(t.S().opts.g.cc.G - 27.76) < 0.011 && +t.doc.getElementById('in3G').value === t.S().opts.g.cc.G && t.S().opts.g.oc.E === 200, t.S().opts.g.cc.G);
  t.click('#b3Reset'); t.click('#model3 [data-x3]');
  // vibration modes: kept while only supports change, labelled, gone when the model changes
  t.click('#b3Modes'); await t.wait(1500);
  const md0 = t.ui().modes;
  ok('I modes say what moves', !!md0 && md0.list[0].local === false && md0.list.filter((q) => q.local).length === 12 && t.text('res3Where') === 'whole hull', t.text('res3Where'));
  t.click('#b3ModeNext'); t.click('#b3ModeNext'); ok('I the third mode is the struts on their own', t.text('res3Where') === 'struts only');
  t.click('#b3ModeList'); ok('I the list names both kinds', /Struts/.test(t.doc.getElementById('det3Body').querySelectorAll('tr[data-mi3]')[2].textContent) && /Hull/.test(t.doc.getElementById('det3Body').querySelectorAll('tr[data-mi3]')[0].textContent));
  t.click('#details3 [data-x3]');
  t.click('#tools3 [data-m3="support"]'); t.click('[data-s3="pin"]'); t.tapNode('c0:0');
  ok('I a new support leaves the modes of the free hull alone', t.ui().modes === md0 && t.ui().mode === 'support');
  t.click('#b3Modes'); ok('I modes come back at once', t.ui().mode === 'modes' && t.ui().modes === md0 && !t.ui().result);
  t.frame(); ok('I mode shape drawn after coming back', painted(t) > 0.12);
  t.click('#b3Params'); setG('st', 'in3T', 30); ok('I a new wall thickness drops the old modes', t.ui().modes === null && t.ui().mode === 'view');
  t.click('#b3Reset'); t.click('#model3 [data-x3]');
  // a clamp shows its fixing moments; a far too large load gives a warning
  t.click('#b3Params'); t.click('#model3 [data-c3="empty"]'); if (!t.hidden('model3')) t.click('#model3 [data-c3="empty"]');
  t.click('#tools3 [data-m3="support"]'); t.click('[data-s3="clamp"]'); t.tapNode('c0:0');
  t.click('#tools3 [data-m3="load"]'); t.click('[data-k3="F"]'); t.setInput('load3Val', 2); t.click('[data-d3="0+"]'); t.tapNode('c1:6');
  t.click('#b3Solve'); t.click('#b3Details');
  ok('I fixing moments of a clamp are listed', t.ui().mode === 'result' && /Fixing moment/.test(t.doc.getElementById('det3Body').textContent) && t.doc.getElementById('toast3').hidden);
  t.click('#details3 [data-x3]');
  t.click('#tools3 [data-m3="load"]'); t.setInput('load3Val', 900); t.tapNode('c1:6'); t.click('#b3Solve');
  ok('I a load far beyond the steel gives a warning', t.ui().mode === 'result' && /yield|buckl|large/.test(t.text('toast3')) && /See Details/.test(t.text('toast3')), t.text('toast3'));
  t.click('#b3Details'); ok('I and the warning heads the details', !!t.doc.querySelector('#det3Body p.warn'));
  t.click('#details3 [data-x3]');
  ok('I no errors so far', t.errors.length === 0, t.errors);
  // a fault inside the calculation is caught and reported
  const realSolve = t.api().FEM3.solve; t.api().FEM3.solve = () => { throw new Error('made-up fault'); };
  t.click('#b3Solve'); ok('I a fault in the calculation is caught and said', /unexpected error/.test(t.text('toast3')) && t.errors.length === 1);
  t.api().FEM3.solve = realSolve; t.errors.length = 0;
  t.click('#b3Solve'); ok('I and it works again afterwards', t.ui().mode === 'result');
  t.click('#pl2'); await t.wait(30);
  ok('I leaving 3D takes #floater off the link', t.win.location.hash === '' && t.doc.getElementById('toast3').hidden, t.win.location.hash);
  t.close();

  t = open(O({ storage: { 'femmobile3d.v1': '{"v":1,"open":true,"opts":{"E":200,"G":10},"supports":[{"key":"c2:4","type":"water"},{"key":"p0:1","type":"water"},{"key":"toString","type":"pin"},{"key":"c1:0","type":"constructor"},{"key":"c1:0","type":"toString"}],"loads":[{"key":"constructor","kind":"F","axis":0,"val":1}]}' } }));
  await t.wait(120);
  ok('I old or odd saved entries are tidied', t.S().supports.length === 1 && t.S().supports[0].key === 'c2:1' && t.S().loads.length === 0 && t.S().opts.g.cc.G === 79.3 && t.S().opts.g.cc.mat === 'steel' && t.errors.length === 0, JSON.stringify(t.S().supports) + JSON.stringify(t.S().loads) + JSON.stringify(t.S().opts) + t.errors);
  t.close();

  t = open(O({ w: 1600, h: 900, dpr: 1, hash: '#floater', calm: true })); await t.wait(120);
  const bd = t.api().buffers();
  ok('I a large desktop window is drawn with a bounded buffer', bd.rs === 0.75 && bd.bw === 1200 && painted(t) > 0.05, bd.rs + ' ' + bd.bw);
  t.click('#b3Solve'); t.frame(); ok('I with reduced motion the result is shown without the build-up', t.ui().mode === 'result' && t.ui().anim === 1 && t.errors.length === 0, t.errors);
  t.close();

  // tiny leftovers in the result tables read as 0, not as powers of ten
  t = open(O({ hash: '#floater' })); await t.wait(120);
  t.click('#b3Solve'); t.click('#b3Details');
  const cells = Array.from(t.doc.querySelectorAll('#det3Body td, #det3Body th')).map((c) => c.textContent);
  ok('I the result tables hold no power-of-ten leftovers', cells.length > 40 && !cells.some((c) => /\de[-+]\d/.test(c)) && cells.indexOf('-5.29') >= 0 && cells.indexOf('-0.0091') >= 0, cells.filter((c) => /\de[-+]\d/.test(c)).join(' '));
  t.close();

  // J: the 2D app beside the 3D screen
  t = open(O({})); await t.wait(120);
  const two = () => t.win.FEMSketch.ui;
  t.click('#bMenu'); t.click('#menu [data-ex="portal"]'); await t.wait(60);
  t.click('#bModes'); await t.wait(250);
  const q0 = two().phase; await t.wait(250);
  ok('J a 2D mode is moving before 3D opens', two().mode === 'modes' && two().phase > q0, two().mode + ' ' + two().phase);
  t.click('#pl3'); await t.wait(150);
  const q1 = two().phase; await t.wait(300);
  ok('J the 2D mode rests while the 3D screen covers it', t.ui().on && two().phase === q1, two().phase - q1);
  t.click('#pl2'); await t.wait(300);
  ok('J and moves again when 3D closes', !t.ui().on && two().mode === 'modes' && two().phase > q1, two().phase - q1);
  t.click('#tools [data-mode="draw"]'); await t.wait(40);
  t.click('#bSolve'); await t.wait(60);
  ok('J the 2D solve still works after a visit to 3D', two().mode === 'result' && two().result && two().result.maxDisp > 0 && t.errors.length === 0, two().mode + ' ' + t.errors);
  t.close();

  // ---------- K. the section plane ----------
  {
  t = open(O({ hash: '#floater' })); await t.wait(120);
  const ids = () => { t.frame(); const b = t.api().buffers(); const n = { any: 0, ins: 0, bulk: 0, stf: 0 }; for (let i = 0; i < b.idb.length; i++) { const v = b.idb[i]; if (!v) continue; n.any++; if (v & 0x4000) n.ins++; const w = v & 0x3fff; if (w >= 3000) n.stf++; else if (w >= 2000) n.bulk++; } return n; };
  const ovAlpha = (key) => { t.frame(); const p = t.nodeXY(key), o = t.surface('ov3'), k = o.width / t.W, d = o.getContext('2d').getImageData(Math.round((p[0] - 14) * k), Math.round((p[1] - 6) * k), Math.round(28 * k), Math.round(24 * k)).data; let m = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > m) m = d[i]; return m; };
  const k0 = ids();
  ok('K without a section only the outside is drawn', k0.any > 20000 && k0.ins === 0 && k0.bulk === 0 && k0.stf === 0 && t.S().clip.on === false && t.hidden('clip3') && !t.hidden('h3View') && t.hidden('h3Clip'), JSON.stringify(k0));
  ok('K the Section button is in the view tools', t.shown('#t3Clip') && /Section/.test(t.text('t3Clip')) && !t.doc.getElementById('t3Clip').classList.contains('on'));
  t.click('#t3Clip');
  const k1 = ids();
  ok('K section on: the plane is across Y at 0', t.S().clip.on === true && t.S().clip.axis === 1 && t.S().clip.pos === 0 && !t.hidden('clip3') && t.hidden('h3View') && t.doc.getElementById('t3Clip').classList.contains('on') && t.doc.querySelector('[data-ca="1"]').classList.contains('on'));
  ok('K part of the hull is taken away and its inside shows', k1.any < 0.8 * k0.any && k1.ins > 0.15 * k1.any && k1.bulk === 0 && k1.stf === 0, JSON.stringify(k1));
  ok('K the plane is named above the model', t.texts.indexOf('Section at Y = 0 m') >= 0);
  ok('K an empty hull says how to fill it', !t.hidden('h3Clip') && /stiffeners and bulkheads/.test(t.text('h3Clip')));
  const sl = t.doc.getElementById('clip3Pos'), BB = t.api().box();
  ok('K the slider runs over the hull', +sl.min === BB[1][0] && +sl.max === BB[1][1] && sl.step === '0.25' && +sl.value === 0 && sl.getAttribute('aria-valuetext') === 'Section at Y = 0 m' && BB[1][0] === -51 && BB[1][1] === 51 && BB[2][0] === -20 && BB[2][1] === 15, JSON.stringify(BB));
  const C1 = t.api().clipValues(), V = t.api().skin().V; let cOk = C1.length === V.length, cPos = 0;
  for (let i = 0; i < V.length; i++) { if (Math.abs(C1[i] - t.S().clip.sgn * V[i][1]) > 1e-4) cOk = false; if (C1[i] > 1e-4) cPos++; }
  ok('K each point of the skin knows its side of the plane', cOk && cPos > 0.2 * V.length && cPos < 0.8 * V.length, cPos + ' of ' + V.length);
  // the half towards you goes: flipped, the outside of the near half hides the inside
  const sg = t.S().clip.sgn; t.click('#b3Flip'); const k2 = ids();
  ok('K Flip shows the other half', t.S().clip.sgn === -sg && k2.ins < 0.2 * k1.ins && k2.any > 0.3 * k0.any, JSON.stringify(k2));
  t.click('#b3Flip'); ok('K and back', t.S().clip.sgn === sg && ids().ins === k1.ins);
  // symbols on the half that is gone are faint
  const Mk = t.api().model(), goneKey = t.S().supports.map((q) => q.key).find((key) => { const n = Mk.nodes.find((q) => q.key === key); return sg * n.y > 0.01; }), keptKey = t.S().supports.map((q) => q.key).find((key) => { const n = Mk.nodes.find((q) => q.key === key); return sg * n.y < -0.01; });
  ok('K one support each side of the plane', !!goneKey && !!keptKey, goneKey + ' ' + keptKey);
  ok('K a support on the removed half is drawn faint', ovAlpha(goneKey) < 200 && ovAlpha(goneKey) > 30 && ovAlpha(keptKey) === 255, ovAlpha(goneKey) + ' ' + ovAlpha(keptKey));
  // moving the plane
  t.setInput('clip3Pos', 20); const k3 = ids();
  ok('K the slider moves the plane', t.S().clip.pos === 20 && t.texts.indexOf('Section at Y = 20 m') >= 0 && sl.getAttribute('aria-valuetext') === 'Section at Y = 20 m' && k3.any !== k1.any, JSON.stringify(k3));
  t.click('[data-ca="2"]');
  ok('K across Z it starts below the waterline', t.S().clip.axis === 2 && t.S().clip.pos === -10 && +sl.min === -20 && +sl.max === 15 && +sl.value === -10 && t.doc.querySelector('[data-ca="2"]').classList.contains('on') && !t.doc.querySelector('[data-ca="1"]').classList.contains('on'));
  const k4 = ids(); ok('K a level cut opens every column and pontoon', k4.ins > 2000 && t.texts.indexOf('Section at Z = -10 m') >= 0, JSON.stringify(k4));
  t.click('[data-ca="0"]');
  ok('K across X at 0', t.S().clip.axis === 0 && t.S().clip.pos === 0 && +sl.min === BB[0][0] && +sl.max === BB[0][1] && ids().ins > 2000);
  t.api().setClip({ pos: 500 }); ok('K the plane stays inside the hull', t.S().clip.pos === BB[0][1], t.S().clip.pos);
  t.click('[data-ca="1"]');
  // with stiffeners and bulkheads inside
  t.click('#b3Params'); t.click('#b3Example'); t.click('#model3 [data-x3]');
  const k5 = ids();
  ok('K with the example layout the section shows bulkheads and stiffeners', k5.bulk > 1000 && k5.stf > 500 && k5.ins > 2000 && t.hidden('h3Clip') && !!t.api().model().inner, JSON.stringify(k5));
  t.click('#t3Clip'); const k6 = ids();
  ok('K with the section off the inside parts are hidden again', t.S().clip.on === false && k6.ins === 0 && k6.bulk === 0 && k6.stf === 0 && k6.any === k0.any && t.hidden('clip3') && !t.hidden('h3View'), JSON.stringify(k6));
  t.click('#t3Clip');
  // the section stays through a solve and through the modes, and cuts the material
  t.click('#b3Solve'); await t.wait(1100); const k7 = ids();
  ok('K the result is drawn cut open', t.ui().mode === 'result' && k7.ins > 2000 && k7.bulk > 1000 && t.texts.indexOf('Section at Y = 0 m') >= 0 && t.errors.length === 0, JSON.stringify(k7) + t.errors);
  t.click('#b3Modes'); await t.wait(2200); const k8 = ids();
  ok('K a mode shape is drawn cut open', t.ui().mode === 'modes' && k8.ins > 2000 && k8.bulk > 1000 && t.errors.length === 0, JSON.stringify(k8) + t.errors);
  t.click('#tools3 [data-m3="support"]'); t.click('[data-s3="pin"]');
  const nSup = t.S().supports.length; t.tapNode('c0:6');
  ok('K points can still be picked with the section on', t.S().supports.length === nSup + 1 && t.S().supports[nSup].key === 'c0:6', JSON.stringify(t.S().supports));
  await t.wait(700);
  const savedK = t.win.localStorage.getItem('femmobile3d.v1');
  ok('K the section is saved', /"clip":\{"on":true,"axis":1,"pos":0/.test(savedK), savedK.slice(0, 200));
  ok('K no errors', t.errors.length === 0, t.errors);
  t.close();
  t = open(O({ storage: { 'femmobile3d.v1': savedK } })); await t.wait(150);
  ok('K reopens cut open with the same layout', t.S().clip.on === true && t.S().clip.axis === 1 && !t.hidden('clip3') && t.S().opts.g.pon.nB === 4 && ids().bulk > 1000 && t.errors.length === 0, JSON.stringify(t.S().clip) + t.errors);
  t.close();
  t = open(O({ storage: { 'femmobile3d.v1': '{"v":1,"open":true,"clip":{"on":true,"axis":7,"pos":"x","sgn":5}}' } })); await t.wait(120);
  ok('K a damaged saved section is cleaned', t.S().clip.on === true && t.S().clip.axis === 1 && t.S().clip.pos === 0 && t.S().clip.sgn === 1 && t.errors.length === 0, JSON.stringify(t.S().clip) + t.errors);
  t.close();
  t = open(O({ storage: { 'femmobile3d.v1': '{"v":1,"open":true,"clip":{"on":true,"axis":2,"pos":150,"sgn":-1}}' } })); await t.wait(120);
  ok('K a saved plane outside the hull is brought back in', t.S().clip.axis === 2 && t.S().clip.pos === 15 && t.S().clip.sgn === -1 && t.errors.length === 0, JSON.stringify(t.S().clip));
  t.close();
  t = open(O({ hash: '#floater', dark: true, w: 844, h: 300 })); await t.wait(120);
  t.click('#t3Clip'); t.click('#b3Params'); t.click('#b3Example'); t.click('#model3 [data-x3]');
  ok('K dark and turned on its side: drawn cut open, no errors', ids().bulk > 300 && t.errors.length === 0, t.errors);
  t.close();

  }
  // ---------- L. members, what is inside them, and materials ----------
  {
  t = open(O({ hash: '#floater' })); await t.wait(120);
  const FEM3 = () => t.api().FEM3, massT = () => FEM3().steelMass(t.api().model()) / 1000, shownT = () => +(/with these values: ([\d,.]+) t/.exec(t.text('m3Mass')) || [0, 'NaN'])[1].replace(/,/g, '');
  t.click('#b3Solve');
  near('L the thrust case is as before the member settings', t.ui().maxHull * 1e3, 32.2135, 3e-5);
  const hull0 = t.ui().maxHull, fit0 = t.ui().fit;
  const by0 = t.ui().result.memberForces, tw0 = t.ui().result.U[6 * t.api().model().nodes.findIndex((n) => n.key === 'c0:6')], pon0 = by0[t.api().model().members.find((m) => m.key === 'pon0').id].M, col1 = by0[t.api().model().members.find((m) => m.key === 'col1').id].M;
  const sig0 = t.api().model().members.map((m) => t.ui().result.memberForces[m.id].sig / 1e6), strut0 = t.api().model().members.findIndex((m) => m.key === 'strut0');
  const m0 = massT(); near('L starting mass as before', m0, 3958.0, 1e-5);
  t.click('#b3Params');
  ok('L four groups of members', t.doc.querySelectorAll('#model3 [data-g3]').length === 4 && Array.from(t.doc.querySelectorAll('#model3 [data-g3]')).map((b) => b.textContent).join('|') === 'Centre column|Outer columns|Pontoons|Struts');
  ok('L the section of the centre column is read out', /centre column: area 1\.56 m², second moment of area 19\.3 m⁴|centre column: area 1\.56 m²; second moment of area 19\.3 m⁴/.test(t.text('m3Sec')) && /Mass of the centre column: 429 t/.test(t.text('m3Sec')), t.text('m3Sec'));
  t.click('#model3 [data-g3="pon"]'); ok('L a pontoon has two second moments', /one pontoon: area 1\.94 m²/.test(t.text('m3Sec')) && /17\.8 m⁴ for bending up and down and 43 m⁴ sideways/.test(t.text('m3Sec')) && /617 t/.test(t.text('m3Sec')), t.text('m3Sec'));
  // stiffeners
  const res1 = t.ui().result;
  setG('cc', 'in3NS', 24);
  ok('L stiffeners in the centre column add area and mass and solve again', t.S().opts.g.cc.nS === 24 && t.S().opts.g.oc.nS === 0 && t.ui().result !== res1 && t.ui().mode === 'result' && /area 1\.8 m², of which stiffeners 0\.24 m²/.test(t.text('m3Sec')) && !!t.api().model().inner && t.api().model().inner.cc.nS === 24, t.text('m3Sec'));
  near('L 24 stiffeners of 100 cm² over 35 m weigh 65.9 t', massT() - m0, 24 * 0.01 * 35 * 7.85, 1e-6);
  ok('L the mass line follows', Math.abs(shownT() - massT()) < 0.6, t.text('m3Mass'));
  t.setInput('in3NS', 2.5, 'change'); ok('L half a stiffener is refused', t.S().opts.g.cc.nS === 24 && t.doc.getElementById('in3NS').value === '24' && /whole number between 0 and 72/.test(t.text('toast3')), t.text('toast3'));
  t.setInput('in3NS', 80, 'change'); ok('L too many stiffeners are refused', t.S().opts.g.cc.nS === 24 && /between 0 and 72/.test(t.text('toast3')));
  t.setInput('in3AS', 200, 'change'); ok('L a larger stiffener', t.S().opts.g.cc.aS === 200 && /of which stiffeners 0\.48 m²/.test(t.text('m3Sec')), t.text('m3Sec'));
  t.setInput('in3AS', 0, 'change'); ok('L a stiffener of no area is refused', t.S().opts.g.cc.aS === 200 && /between 1 and 2,000/.test(t.text('toast3')), t.text('toast3'));
  // bulkheads are mass only
  const m1 = massT(), I1 = t.api().model().secs[0].Iy, A1 = t.api().model().secs[0].A;
  t.setInput('in3NB', 4, 'change'); t.setInput('in3TB', 20, 'change');
  near('L four 20 mm bulkheads in the centre column weigh 48.3 t', massT() - m1, 4 * Math.PI * 4.95 * 4.95 * 0.02 * 7.85, 1e-6);
  ok('L bulkheads add mass and no stiffness', t.S().opts.g.cc.nB === 4 && t.S().opts.g.cc.tB === 20 && t.api().model().secs[0].Iy === I1 && t.api().model().secs[0].A === A1 && /bulkheads included/.test(t.text('m3Sec')) && t.api().model().inner.cc.nB === 4, t.text('m3Sec'));
  t.setInput('in3NB', 13, 'change'); ok('L too many bulkheads are refused', t.S().opts.g.cc.nB === 4 && /between 0 and 12/.test(t.text('toast3')));
  // materials
  setG('pon', 'sel3Mat', 'alu');
  ok('L aluminium pontoons', t.S().opts.g.pon.mat === 'alu' && t.hidden('own3') && t.api().model().secs[2].E === 70e9 && t.api().model().secs[2].G === 26.3e9 && t.api().model().secs[2].rho === 2660 && !t.api().model().secs[0].E === false && t.api().model().secs[1].rho !== 2660, JSON.stringify([t.api().model().secs[2].E, t.api().model().secs[2].rho, t.api().model().secs[1].rho]));
  near('L aluminium pontoons are lighter by the ratio of the densities', massT() - m1 - 4 * Math.PI * 4.95 * 4.95 * 0.02 * 7.85, -3 * 617.2 * (1 - 2660 / 7850), 2e-3);
  t.click('#b3Reset'); ok('L starting values come back', t.S().opts.g.pon.mat === 'steel' && t.S().opts.g.cc.nS === 0 && t.S().opts.g.cc.nB === 0 && Math.abs(massT() - m0) < 1e-6 && t.api().model().inner === null && /3,958 t/.test(t.text('m3Mass')));
  // the yield of the chosen material sets the warning
  t.click('#model3 [data-x3]'); t.click('#b3Solve');
  ok('L steel struts under the thrust stay below yield', sig0[strut0] > 20 && sig0[strut0] < 355 && !/yield/.test(t.text('toast3')), sig0[strut0] + ' ' + t.text('toast3'));
  t.click('#b3Params'); setG('st', 'sel3Mat', 'own');
  const res2 = t.ui().result; t.setInput('in3Fy', Math.floor(sig0[strut0]) - 5, 'change');
  ok('L a new yield strength is kept without a new solve', t.S().opts.g.st.fy === Math.floor(sig0[strut0]) - 5 && t.ui().result === res2);
  t.click('#model3 [data-x3]'); t.click('#b3Solve');
  ok('L a lower yield strength gives the warning with its own number', new RegExp('above the ' + (Math.floor(sig0[strut0]) - 5) + ' MPa yield of its material').test(t.text('toast3')) && /stress in strut 1 reaches/.test(t.text('toast3')), t.text('toast3'));
  t.click('#b3Params'); t.setInput('in3Rho', 50, 'change'); ok('L a density of 50 is refused', t.S().opts.g.st.rho === 7850 && /between 100 and 20,000/.test(t.text('toast3')), t.text('toast3'));
  t.click('#b3Reset'); t.click('#model3 [data-x3]');
  // struts as bars
  t.click('#tools3 [data-m3="load"]'); t.click('[data-k3="F"]'); t.setInput('load3Val', 1); t.tapNode('s0:2');
  ok('L a force on a point along a strut', t.S().loads.some((q) => q.key === 's0:2'));
  const nL = t.S().loads.length;
  t.click('#b3Params'); setG('st', 'sel3Strut', 'bar');
  ok('L struts as bars: one element each, pinned', t.S().opts.strut === 'bar' && t.api().model().members.length === 10 && t.api().model().elems.length === 42 && t.api().model().nodes.length === 40 && t.api().model().elems.filter((e) => e.bar).length === 3);
  ok('L the force along the strut goes, and you are told why', t.S().loads.length === nL - 1 && /a bar has no points along it/.test(t.text('toast3')), t.text('toast3'));
  t.click('#model3 [data-x3]'); t.click('#b3Solve');
  const rb = t.ui().result, mb = t.api().model();
  ok('L bars carry force along their length and no bending under the thrust', t.ui().mode === 'result' && mb.members.filter((m) => m.type === 'strut').every((m) => Math.abs(rb.memberForces[m.id].M) < 1e-6 && Math.abs(rb.memberForces[m.id].N) > 1e5), JSON.stringify(mb.members.filter((m) => m.type === 'strut').map((m) => [rb.memberForces[m.id].N, rb.memberForces[m.id].M])));
  near('L the tower base moves the same with bars as with beams', rb.U[6 * mb.nodes.findIndex((n) => n.key === 'c0:6')], tw0, 1e-3);
  near('L the pontoon bends the same with bars as with beams, to 1%', rb.memberForces[mb.members.find((m) => m.key === 'pon0').id].M, pon0, 0.01);
  near('L and so does the outer column', rb.memberForces[mb.members.find((m) => m.key === 'col1').id].M, col1, 0.01);
  t.click('#b3Details'); ok('L the result sheet explains a bar', /A strut that is a bar/.test(t.text('det3Body')) && /The struts are bars with pinned ends/.test(t.text('det3Body')) && /does not depend on how the struts are modelled/.test(t.text('det3Body')), t.text('det3Body').slice(-400)); t.click('#details3 [data-x3]');
  near('L the bending of columns and pontoons is comparable with bars, to 1%', t.ui().maxHull, hull0, 0.01);
  near('L and the float tilt is the same, to 0.1%', Math.hypot(t.ui().fit.r[0], t.ui().fit.r[1]), Math.hypot(fit0.r[0], fit0.r[1]), 1e-3);
  t.click('#b3Modes'); await t.wait(2200);
  ok('L modes with bars: twenty, none of the struts alone', t.ui().mode === 'modes' && t.ui().modes.list.length === 20 && t.ui().modes.list.filter((q) => q.local).length === 0 && t.errors.length === 0, t.ui().modes && t.ui().modes.list.length + ' ' + t.errors);
  t.click('#b3Params'); setG('st', 'sel3Strut', 'beam'); ok('L beams again', t.api().model().elems.length === 51 && t.ui().modes === null);
  ok('L you are told the modes were closed', !t.hidden('toast3') && /modes were for the old values/.test(t.text('toast3')) && t.ui().mode === 'view', t.text('toast3'));
  // the example layout
  t.click('#b3Example');
  const ex = t.api().EXAMPLE;
  ok('L the example layout fills every column and pontoon', ['cc', 'oc', 'pon'].every((g) => { const a = t.S().opts.g[g]; return a.t === ex.t && a.nS === ex.nS && a.aS === ex.aS && a.nB === ex.nB && a.tB === ex.tB; }) && t.S().opts.g.st.t === 25 && /Example layout/.test(t.text('toast3')));
  ok('L its mass is within 1% of the published hull steel mass', Math.abs(massT() / 3914 - 1) < 0.01 && Math.abs(shownT() - massT()) < 0.6, massT());
  await t.wait(700);
  const savedL = t.win.localStorage.getItem('femmobile3d.v1');
  t.close();
  t = open(O({ storage: { 'femmobile3d.v1': savedL } })); await t.wait(150);
  ok('L the member values are saved and come back', t.S().opts.g.oc.nS === ex.nS && t.S().opts.g.pon.tB === ex.tB && t.S().opts.g.cc.t === ex.t && Math.abs(massT() / 3914 - 1) < 0.01 && t.errors.length === 0, JSON.stringify(t.S().opts.g.oc) + t.errors);
  t.close();
  // a state saved by the earlier version: one wall for the hull, one for the struts, one material
  t = open(O({ storage: { 'femmobile3d.v1': '{"v":1,"open":true,"opts":{"tHull":40,"tStrut":20,"E":70,"G":26,"rho":2700,"struts":false,"rigid":false}}' } })); await t.wait(120);
  ok('L values saved by the earlier version are carried over', ['cc', 'oc', 'pon'].every((g) => t.S().opts.g[g].t === 40 && t.S().opts.g[g].mat === 'own' && t.S().opts.g[g].E === 70 && t.S().opts.g[g].G === 26 && t.S().opts.g[g].rho === 2700) && t.S().opts.g.st.t === 20 && t.S().opts.strut === 'off' && t.S().opts.rigid === false && t.api().model().members.length === 7 && t.api().model().secs[0].E === 70e9 && t.errors.length === 0, JSON.stringify(t.S().opts) + t.errors);
  t.close();
  t = open(O({ storage: { 'femmobile3d.v1': '{"v":1,"open":true,"opts":{"g":{"cc":{"t":-1,"mat":"gold","nS":1e9,"E":"x","G":1,"nB":2.4},"oc":null,"pon":{"mat":"alu","nS":12,"aS":150}},"strut":"rope"}}' } })); await t.wait(120);
  ok('L damaged member values are cleaned', t.S().opts.g.cc.t === 50 && t.S().opts.g.cc.mat === 'steel' && t.S().opts.g.cc.nS === 0 && t.S().opts.g.cc.E === 200 && t.S().opts.g.cc.G === 79.3 && t.S().opts.g.cc.nB === 2 && t.S().opts.g.oc.t === 50 && t.S().opts.g.pon.mat === 'alu' && t.S().opts.g.pon.nS === 12 && t.S().opts.g.pon.aS === 150 && t.S().opts.g.st.t === 25 && t.S().opts.strut === 'beam' && t.errors.length === 0, JSON.stringify(t.S().opts) + t.errors);
  t.close();
  // the sheet on a narrow phone opens without errors (jsdom has no layout, so widths are not checked here)
  t = open(O({ hash: '#floater', w: 320, h: 500 })); await t.wait(120);
  t.click('#b3Params'); setG('st', 'sel3Mat', 'own');
  ok('L sheet with own values on a narrow phone, no errors', !t.hidden('own3') && !t.hidden('f3Strut') && t.errors.length === 0, t.errors);
  t.close();
  }
  // ---------- M. after the review: notices, the section row in results, step buttons, refused values, materials per member ----------
  {
  t = open(O({ hash: '#floater' })); await t.wait(120);
  { const m = t.api().model(), sm = m.members.find((x) => x.key === 'strut0'); t.S().loads.push({ key: m.nodes[sm.nodes[1]].key, kind: 'F', axis: 2, val: 1 }); }
  t.click('#b3Solve');
  t.click('#b3Params'); setG('st', 'sel3Strut', 'bar'); t.click('#model3 [data-x3]');
  ok('M with a result on screen, a load dropped from a strut is still announced', t.ui().mode === 'result' && !!t.ui().result && !t.hidden('toast3') && /a bar has no points along it/.test(t.text('toast3')), t.text('toast3') + ' ' + t.hidden('toast3'));
  t.click('#b3Params'); setG('st', 'sel3Strut', 'beam'); t.click('#model3 [data-x3]');
  t.click('[data-m3="view"]'); t.click('#t3Clip');
  ok('M the section row shows in View', !t.hidden('clip3') && t.ui().mode === 'view');
  t.click('#b3Solve');
  ok('M and stays reachable in a result', t.ui().mode === 'result' && !t.hidden('clip3') && t.hidden('o3View'));
  const p0 = t.S().clip.pos;
  t.click('#b3ClipUp'); near('M plus moves the plane 0.25 m', t.S().clip.pos - p0, 0.25, 1e-12);
  t.click('#b3ClipDn'); t.click('#b3ClipDn'); near('M minus moves it back', t.S().clip.pos - p0, -0.25, 1e-12);
  ok('M the slider follows the buttons', +t.doc.getElementById('clip3Pos').value === t.S().clip.pos && t.ui().mode === 'result' && !!t.ui().result);
  for (let i = 0; i < 500; i++) t.click('#b3ClipDn');
  ok('M minus stops at the end of the box', t.S().clip.pos === t.api().box()[t.S().clip.axis][0], t.S().clip.pos);
  t.click('#b3Modes'); await t.wait(2200);
  ok('M and in Modes', t.ui().mode === 'modes' && !t.hidden('clip3'));
  t.click('[data-m3="support"]');
  ok('M not while placing supports', t.ui().mode === 'support' && t.hidden('clip3'));
  t.click('[data-m3="view"]');
  t.click('#b3Params');
  setG('cc', 'in3NS', 1);
  ok('M one stiffener is refused', t.S().opts.g.cc.nS === 0 && /3 or more stiffeners/.test(t.text('toast3')), t.text('toast3'));
  setG('cc', 'in3NS', 3); ok('M three are taken', t.S().opts.g.cc.nS === 3);
  setG('pon', 'sel3Mat', 'alu'); t.click('#model3 [data-x3]');
  t.click('#b3Solve'); t.click('#b3Details');
  const body = t.text('det3Body');
  ok('M the result names the material of each member', /pontoons aluminium 5083/i.test(body) && /centre column steel s355/i.test(body), body.slice(0, 600));
  t.click('#details3 [data-x3]');
  ok('M no errors', t.errors.length === 0, t.errors);
  t.close();
  t = open(O({ storage: { 'femmobile3d.v1': '{"v":1,"open":true,"opts":{"g":{"oc":{"nS":2}}}}' } })); await t.wait(120);
  ok('M two stiffeners saved by hand become three', t.S().opts.g.oc.nS === 3 && t.errors.length === 0, JSON.stringify(t.S().opts.g.oc));
  t.close();
  }

  // ---------- W. water, waves and a direction vector of your own ----------
  {
  t = open(O()); await t.wait(40); t.click('#pl3'); await t.wait(120);
  t.click('#b3Params'); t.click('[data-c3="waves"]');
  ok('W the waves case: no supports, in water with a wave', t.S().supports.length === 0 && t.S().water.on && t.S().water.wave && t.S().water.draft === 20);
  t.click('[data-m3="load"]'); t.click('[data-k3="w"]');
  ok('W the Water kind shows its chips and hides the value', t.hidden('l3Val') && t.hidden('dirs3') && !t.hidden('t3Water') && !t.doc.getElementById('b3Water') && !t.hidden('b3WaterP') && /20 m draft/.test(t.text('h3Load')), t.text('h3Load'));
  t.frame();
  t.click('#b3Solve'); t.ui().anim = 1; t.frame();
  const r = t.ui().result, w = t.ui().wat;
  ok('W solves free in the water by inertia relief', !!r && !!r.relief && t.ui().mode === 'result', t.text('toast3'));
  near('W the ballast balances the weight at 20 m draft', (w.steel + w.top + w.ballast) * 9.81, w.buoy, 1e-9);
  near('W still-water pressure adds up to the buoyancy', w.parts.still.F[2], w.buoy, 1e-6);
  ok('W the wave pushes along its heading', w.parts.wave.F[0] !== 0 && Math.abs(w.parts.wave.F[1]) < 1e-6 * Math.abs(w.parts.wave.F[0]));
  ok('W at 20 m draft the struts are dry, so no Morison force', w.parts.morison.F.every((v) => v === 0));
  near('W loads and inertia balance', Math.hypot(...r.sums.f.map((v, i) => v + r.sums.r[i])), 0, 1e-3);
  ok('W movements stay small', t.ui().maxShown < 0.5, t.ui().maxShown);
  t.click('#b3Details');
  let det = t.text('det3Body');
  ok('W details give the inputs and the loads by part', /Draft 20 m/.test(det) && /Wave: height 6 m, period 10 s/.test(det) && /Wavelength 156/.test(det) && /Still-water pressure/.test(det) && /Morison on the struts/.test(det) && /Out of balance/.test(det) && /inertia relief balances/.test(det) && /speeds it up/.test(det), det.slice(0, 1500));
  t.click('#details3 [data-x3]');
  t.click('#b3WaterP');
  ok('W Parameters opens with the water values, not at the case question', !t.hidden('model3') && t.hidden('m3Ask') && !!t.doc.querySelector('#model3 #h3Water') && t.doc.getElementById('in3Draft').value === '20' && /ballast that balances them/.test(t.text('w3Line')), t.text('w3Line'));
  ok('W the sheet shows the main fields first and keeps the rest under More settings', !t.hidden('w3Main') && !t.hidden('w3WaveF') && t.hidden('w3More') && t.text('b3WMore') === 'More settings', t.text('b3WMore'));
  t.click('#b3WMore');
  ok('W More settings opens topside, density, depth, phase, CD and CM', !t.hidden('w3More') && t.text('b3WMore') === 'Fewer settings' && t.doc.getElementById('in3WRho').value === '1025' && t.doc.getElementById('in3Depth').value === '200');
  t.setInput('in3CD', 1.5, 'change'); t.setInput('in3Depth', 100, 'change');
  ok('W a value under More settings is taken', t.S().water.CD === 1.5 && t.S().water.h === 100);
  t.click('#b3WUsual');
  ok('W Use the usual values puts them back', t.S().water.CD === 1 && t.S().water.h === 200 && t.doc.getElementById('in3Depth').value === '200' && /usual values/.test(t.text('toast3')), t.text('toast3'));
  t.click('#b3WUsual'); ok('W pressing it again says so', /already the usual/.test(t.text('toast3')));
  t.png('out/3d-water-sheet-more.png');
  t.click('#b3WMore'); ok('W Fewer settings hides them again', t.hidden('w3More'));
  t.click('#sw3Wave'); ok('W with the wave off its fields are hidden', !t.S().water.wave && t.hidden('w3WaveF'));
  t.click('#sw3Wave'); ok('W and back on they show', t.S().water.wave && !t.hidden('w3WaveF'));
  t.click('#sw3Water'); ok('W out of the water only the switch shows', !t.S().water.on && t.hidden('w3Main'));
  t.click('#sw3Water'); ok('W back in the water', t.S().water.on && !t.hidden('w3Main'));
  t.png('out/3d-water-sheet.png');
  const bal = Math.round(w.ballast / 1000);
  t.click('[data-wh3="ballast"]');
  ok('W switching to ballast keeps where it floats', t.S().water.how === 'ballast' && t.S().water.ballast === bal && /floats at 20 m draft/.test(t.text('w3Line')), t.text('w3Line'));
  t.setInput('in3Ballast', bal + 5000, 'change');
  ok('W more ballast, deeper draft', +(/floats at ([\d.]+) m draft/.exec(t.text('w3Line')) || [0, 0])[1] > 20.5, t.text('w3Line'));
  t.setInput('in3Ballast', 99999, 'change');
  ok('W too much ballast: it would sink', /would sink/.test(t.text('w3Line')), t.text('w3Line'));
  t.click('#model3 [data-x3]'); t.click('#b3Solve');
  ok('W solving a sinking floater is refused with the reason', !t.ui().result && /would sink/.test(t.text('toast3')), t.text('toast3'));
  t.click('#b3Params'); t.click('[data-wh3="draft"]'); t.setInput('in3Draft', 1, 'change');
  ok('W too shallow a draft says why', /weigh more than the water/.test(t.text('w3Line')), t.text('w3Line'));
  t.setInput('in3Draft', 50, 'change');
  ok('W a draft above the column top is refused', t.S().water.draft === 1 && /goes from 1 to/.test(t.text('toast3')), t.text('toast3'));
  t.setInput('in3Draft', 36, 'change'); ok('W 36 m is past the 34.9 m limit', t.S().water.draft === 1);
  t.setInput('in3Draft', 34.8, 'change'); t.setInput('in3H', 10, 'change'); t.setInput('in3Dir', 90, 'change'); t.setInput('in3Phase', 90, 'change');
  ok('W at 34.8 m draft the struts get a wave force', !/struts are above/.test(t.text('w3Wave')), t.text('w3Wave'));
  t.click('#model3 [data-x3]'); t.click('#b3Solve');
  const w2 = t.ui().wat;
  ok('W deep draft, heading 90: Morison on the struts, wave along Y', !!t.ui().result && w2.parts.morison.F.some((v) => v !== 0) && Math.abs(w2.parts.wave.F[1]) > 10 * Math.abs(w2.parts.wave.F[0]), JSON.stringify(w2.parts));
  t.click('#b3Params'); t.setInput('in3H', 30, 'change');
  ok('W a breaking wave is flagged', /would break/.test(t.text('w3Wave')), t.text('w3Wave'));
  t.setInput('in3H', 6, 'change'); t.setInput('in3Draft', 20, 'change'); t.setInput('in3Dir', 0, 'change'); t.setInput('in3Phase', 0, 'change');
  t.click('#model3 [data-x3]');
  t.click('[data-m3="support"]'); t.click('[data-s3="pin"]'); t.tapNode('c1:0'); t.tapNode('c2:0'); t.tapNode('c3:0');
  t.click('#b3Solve');
  ok('W on supports: no relief, reactions take the wave', !!t.ui().result && !t.ui().result.relief && Math.abs(t.ui().result.sums.r[0] + t.ui().result.sums.f[0]) < 1, t.text('toast3'));
  t.click('#b3Details'); det = t.text('det3Body');
  ok('W details say the supports take it', /supports take the out-of-balance load/.test(det) && /Sum of reactions/.test(det));
  t.click('#details3 [data-x3]');
  t.click('[data-m3="load"]'); t.click('[data-k3="F"]'); t.click('#t3Grav');
  ok('W own weight stays on in water', /always a load/.test(t.text('toast3')) && t.doc.getElementById('t3Grav').classList.contains('on'));
  t.click('#t3Vec');
  ok('W vector row shows with three boxes', !t.hidden('vec3') && t.doc.getElementById('t3Vec').classList.contains('on'));
  t.setInput('load3Val', 100); t.setInput('v30', 1); t.setInput('v31', 1); t.setInput('v32', 0);
  ok('W components shown next to the input', /X 70\.7, Y 70\.7, Z 0 MN/.test(t.text('v3Comp')), t.text('v3Comp'));
  t.tapNode('c0:6');
  const lv = t.S().loads.find((q) => q.key === 'c0:6' && q.d);
  ok('W load stored with its vector', !!lv && lv.val === 100 && lv.d.join() === '1,1,0' && /X 70\.7, Y 70\.7/.test(t.text('toast3')), t.text('toast3'));
  t.setInput('v30', 0); t.setInput('v31', 0);
  ok('W a zero vector says so', /at least one value/.test(t.text('v3Comp')));
  const nl = t.S().loads.length; t.tapNode('c0:5');
  ok('W a zero vector is refused on tap', t.S().loads.length === nl && /vector is zero/.test(t.text('toast3')), t.text('toast3'));
  t.setInput('v30', 1);
  t.click('[data-k3="q"]'); t.setInput('load3Val', 20); t.setInput('v32', -1);
  t.frame(); const Mm = t.api().model(), sk = t.api().skin(), pid = Mm.members.find((m) => m.type === 'pon').id;
  const ax = sk.axes.find((a) => a.member === pid), mid = t.api().screen(ax.v[1]); t.tapScreen(mid[0], mid[1]);
  const dl = t.S().dloads.find((q) => q.d);
  ok('W line load along a vector', !!dl && dl.d.join() === '1,0,-1', JSON.stringify(t.S().dloads) + t.text('toast3'));
  t.click('[data-m3="view"]'); t.frame(); t.click('#b3Solve');
  const ML = t.api().model(), fl = ML.loads.find((q) => q.n === ML.nodes.findIndex((n) => n.key === 'c0:6') && q.f[0] > 1);
  ok('W the vector force goes in as 70.7 MN along X and Y', !!fl && Math.abs(fl.f[0] - 70.71e6) < 1e4 && Math.abs(fl.f[1] - 70.71e6) < 1e4 && fl.f[2] === 0);
  const dq = (ML.dloads || []).find((q) => Math.abs(q.w[2]) > 0 && q.w[0] > 0);
  ok('W the vector line load is 14.1 kN/m along X and -Z', !!dq && Math.abs(dq.w[0] - 14142) < 1 && Math.abs(dq.w[2] + 14142) < 1);
  t.click('[data-m3="load"]'); t.click('[data-d3="2-"]');
  ok('W picking an axis turns the vector off', !t.ui().useVec && t.hidden('vec3'));
  await t.wait(500);
  const saved = JSON.parse(t.win.localStorage.getItem('femmobile3d.v1'));
  ok('W water and vectors are saved', saved.water && saved.water.on === true && saved.loads.some((q) => q.d) && saved.dloads.some((q) => q.d));
  ok('W no errors', t.errors.length === 0, t.errors);
  t.close();
  t = open(O({ storage: { 'femmobile3d.v1': JSON.stringify({ v: 1, open: true, water: { on: true, how: 'ballast', ballast: 'x', draft: 99, H: -3 }, loads: [{ key: 'c0:6', kind: 'F', axis: 0, val: 5, d: [0, 0, 0] }, { key: 'c0:6', kind: 'F', axis: 0, val: 5, d: [1, 'a', 0] }, { key: 'c0:5', kind: 'F', axis: 0, val: 5, d: [0, 1, 0] }] }) } })); await t.wait(120);
  const S2 = t.S();
  ok('W bad saved water values fall back', S2.water.on && S2.water.how === 'ballast' && S2.water.ballast === 14500 && S2.water.draft === 20 && S2.water.H === 6, JSON.stringify(S2.water));
  ok('W a zero or broken saved vector is dropped, a good one kept', !S2.loads[0].d && !S2.loads[1].d && S2.loads[2].d.join() === '0,1,0');
  ok('W no errors after loading', t.errors.length === 0, t.errors);
  t.close();
  }

  // ---------- X. Select points, members and hull faces; supports and loads on the selection; pressure and wind on faces ----------
  {
    let t = open(O({ hash: '#floater' })); await t.wait(120); t.frame();
    const api = t.api(), SK = () => api.skin(), M = () => api.model();
    const mid = (f) => { const p = f.v.map((v) => api.screen(v)); return [p.reduce((a, b) => a + b[0], 0) / p.length, p.reduce((a, b) => a + b[1], 0) / p.length]; };
    const L = () => t.ui().sel3.L;
    ok('X the floater has Select between View and Support', [...t.doc.querySelectorAll('#tools3 button')].map((b) => b.textContent).join() === 'View,Select,Support,Load,Erase,Solve,Modes');
    t.click('[data-m3="select"]'); t.frame();
    ok('X Select offers Point, Member and Hull face, Tap or Box', t.shown('#o3Select') && [...t.doc.querySelectorAll('[data-f3]')].map((b) => b.textContent).join() === 'Point,Member,Hull face' && [...t.doc.querySelectorAll('[data-w3]')].map((b) => b.textContent).join() === 'Tap,Box');
    ok('X with nothing selected it says what to do', /Tap points to select them/.test(t.text('sel3Txt')) && t.hidden('b3SelClr'));
    t.tapNode('c1:0'); ok('X a tap selects a point', L().p.join() === 'c1:0' && /selected$/.test(t.text('sel3Txt')) && !t.hidden('b3SelClr'));
    t.tapNode('c1:0'); ok('X a second tap drops it', L().p.length === 0);
    t.tapNode('c1:0'); t.tapNode('c2:0'); t.tapNode('c3:0'); t.tapNode('c0:6'); ok('X four points selected', L().p.length === 4 && t.text('sel3Txt') === '4 points selected');
    /* supports on the selection */
    t.click('[data-m3="support"]'); t.click('[data-s3="water"]');
    ok('X Support offers to put it on the selected points', !t.hidden('b3SupSel') && t.text('b3SupSel') === 'Put on the 4 selected points');
    t.S().supports = []; t.click('#b3SupSel');
    ok('X water springs go on the columns half way up the pontoons; the tower top is on the centre column, so on it', t.S().supports.filter((q) => q.type === 'water').map((q) => q.key).sort().join() === 'c0:1,c1:1,c2:1,c3:1', JSON.stringify(t.S().supports) + t.text('toast3'));
    t.click('[data-m3="select"]'); t.click('.chip#b3SelClr'); t.tapNode('c1:2'); t.click('[data-m3="support"]'); t.click('[data-s3="hold"]'); t.click('#b3SupSel');
    ok('X a sideways hold on the selected point', t.S().supports.some((q) => q.key === 'c1:2' && q.type === 'hold'));
    /* a force on selected points */
    t.click('[data-m3="select"]'); t.click('#b3SelClr'); t.tapNode('c1:6'); t.tapNode('c2:6');
    t.click('[data-m3="load"]'); t.click('[data-k3="F"]'); t.setInput('load3Val', '1.5'); t.click('[data-d3="0+"]');
    ok('X Load offers to put the force on the 2 selected points', !t.hidden('b3Apply') && t.text('b3Apply') === 'Put on the 2 selected points');
    const nl = t.S().loads.length; t.click('#b3Apply');
    ok('X a 1.5 MN force goes on each', t.S().loads.length === nl + 2 && t.S().loads.slice(-2).every((q) => q.kind === 'F' && q.val === 1.5 && q.axis === 0), JSON.stringify(t.S().loads));
    t.click('[data-k3="q"]'); ok('X a line load needs members: no button with only points selected', t.hidden('b3Apply'));
    /* members */
    t.click('[data-m3="select"]'); t.click('[data-f3="m"]'); ok('X the member list starts empty', L().m.length === 0 && /Tap columns, pontoons or struts/.test(t.text('sel3Txt')));
    const pm = M().members.find((m) => m.type === 'pon' && m.idx === 1) || M().members.find((m) => m.type === 'pon'), axl = SK().axes.filter((a) => a.member === pm.id), axp = axl[axl.length >> 1], ap = api.screen(axp.v[1]);
    t.tapScreen(ap[0], ap[1]); ok('X a tap selects a pontoon', L().m.length === 1 && L().m[0] === pm.key, L().m.join() + ' vs ' + pm.key);
    t.click('[data-m3="load"]'); t.click('[data-k3="q"]'); t.setInput('load3Val', '20'); t.click('[data-d3="2-"]'); t.click('#b3Apply');
    ok('X a 20 kN/m line load goes on the member', t.S().dloads.some((q) => q.member === L().m[0] && q.val === -20 && q.axis === 2), JSON.stringify(t.S().dloads));
    /* hull faces: tap, then pressure */
    t.click('[data-m3="select"]'); t.click('[data-f3="f"]'); t.frame();
    const B = SK().faces.map((f, i) => i).filter((i) => SK().faces[i].kind === 'wall' && M().members[SK().faces[i].member].key === 'col1');
    let hit = -1; for (const i of B) { const m = mid(SK().faces[i]); t.tapScreen(m[0], m[1]); if (L().f[0] === SK().faces[i].key) { hit = i; break; } t.click('#b3SelClr'); }
    ok('X a tap selects a face of the hull', hit >= 0 && L().f[0] === SK().faces[hit].key && /^Face of outer column 1 at x/.test(t.text('sel3Txt')), t.text('sel3Txt') + ' ' + L().f.join());
    const m0 = mid(SK().faces[hit]); t.tapScreen(m0[0], m0[1]); ok('X tapped again it is dropped', L().f.length === 0); t.tapScreen(m0[0], m0[1]);
    t.click('[data-m3="load"]'); t.click('[data-k3="p"]');
    ok('X Pressure has Normal and Wind, in kPa, with no axis chips', !t.hidden('p3Dir') && t.hidden('dirs3') && t.text('load3Unit') === 'kPa' && t.hidden('wind3') && !t.hidden('b3Apply') && t.text('b3Apply') === 'Put on the selected face');
    t.setInput('load3Val', '10'); t.click('#b3Apply');
    const g = SK().faces[hit].g, fq = t.S().floads.find((q) => q.f === SK().faces[hit].key);
    ok('X 10 kPa goes on the face, normal to it', !!fq && fq.val === 10 && !fq.d);
    t.click('[data-m3="view"]'); t.click('#b3Solve'); await t.wait(50);
    const fs = api.FEM3.faceLoads(M(), SK(), [{ face: hit, p: 10e3 }]);
    near('X the face pushes p A into the hull', -(fs.F[0] * g.n[0] + fs.F[1] * g.n[1] + fs.F[2] * g.n[2]), 10e3 * g.A, 1e-9);
    ok('X it solves with the pressure', !!t.ui().result && t.errors.length === 0, t.text('toast3'));
    const Mo = M(); ok('X the face load reaches the frame of column 1', fs.eloads.length + fs.loads.length > 0 && fs.eloads.every((q) => Mo.elems[q.e].member === Mo.members.find((m) => m.key === 'col1').id));
    /* a box takes the faces that are fully inside it and seen */
    t.click('[data-m3="select"]'); t.click('#b3SelClr'); t.click('[data-w3="box"]'); const az = t.cam().az;
    t.drag([5, 5], [t.W - 5, t.H - 5]);
    const nBox = L().f.length;
    ok('X a box round the whole floater selects the faces it can see, and does not turn the view', nBox > 100 && nBox < SK().faces.length && t.cam().az === az && /faces added/.test(t.text('toast3')), nBox + ' ' + t.text('toast3'));
    const B2 = { d: (() => { const ca = Math.cos(az), sa = Math.sin(az), ce = Math.cos(t.cam().el), se = Math.sin(t.cam().el); return [ce * ca, ce * sa, se]; })() };
    ok('X every boxed face looks at the eye', L().f.every((k) => { const f = SK().faces.find((q) => q.key === k); return f.g.n[0] * B2.d[0] + f.g.n[1] * B2.d[1] + f.g.n[2] * B2.d[2] > 0 && f.kind !== 'bulk'; }));
    t.click('#b3SelClr'); t.drag([m0[0] - 3, m0[1] - 3], [m0[0] + 3, m0[1] + 3]); ok('X a box smaller than a face takes nothing', L().f.length === 0 && /Nothing new/.test(t.text('toast3')));
    t.drag([5, 5], [t.W - 5, t.H - 5]);
    /* wind on the boxed faces */
    t.click('[data-m3="load"]'); t.click('[data-k3="p"]'); t.click('[data-pw="1"]');
    ok('X Wind shows its direction and a speed box', !t.hidden('wind3') && t.doc.getElementById('w3v0').value === '1' && t.doc.getElementById('w3v1').value === '0');
    t.setInput('w3Spd', '30'); near('X a wind of 30 m/s is 0.551 kPa', +t.doc.getElementById('load3Val').value, 0.55125, 1e-9);
    t.setInput('w3v0', '0'); t.setInput('w3v1', '0'); t.setInput('w3v2', '0'); ok('X a zero wind direction is refused', /not 0/.test(t.text('w3Txt')));
    const nf0 = t.S().floads.length; t.click('#b3Apply'); ok('X and nothing is put on', t.S().floads.length === nf0 && /zero/.test(t.text('toast3')));
    t.setInput('w3v0', '1');
    t.click('#b3Apply'); const W = t.S().floads.filter((q) => q.d);
    ok('X wind along +X goes on every boxed face', W.length === nBox && W.every((q) => q.d.join() === '1,0,0' && Math.abs(q.val - 0.55125) < 1e-9));
    ok('X the message says how many faces the wind reaches', /The wind reaches \d+ of the \d+ faces/.test(t.text('toast3')), t.text('toast3'));
    const items = W.map((q) => ({ face: SK().faces.findIndex((f) => f.key === q.f), p: q.val * 1e3, d: q.d }));
    const wF = api.FEM3.faceLoads(M(), SK(), items).F;
    ok('X the wind pushes along +X only on faces that look into it', wF[0] > 0 && items.every((it) => { const f = SK().faces[it.face]; return f.g.n[0] < 1e-9 || api.FEM3.facePress(f.g, 1, it.d) === 0; }));
    t.frame(); ok('X the faces are drawn with their wind, named once', t.texts.some((x) => /^551 Pa wind, \d+ faces$/.test(x)) && t.texts.some((x) => /^no wind, \d+ faces$/.test(x)), t.texts.filter((x) => /wind/.test(x)).join(' | '));
    t.click('[data-m3="view"]'); t.click('#b3Solve'); await t.wait(50); ok('X it solves with the wind', !!t.ui().result && t.errors.length === 0, t.text('toast3'));
    /* a tap puts pressure on one face; Erase takes it off */
    t.click('[data-m3="load"]'); t.click('[data-k3="p"]'); t.click('[data-pw="0"]'); t.setInput('load3Val', '5'); t.frame();
    const c2 = SK().faces.findIndex((f) => f.kind === 'wall' && M().members[f.member].key === 'col2' && t.S().floads.every((q) => q.f !== f.key) && (() => { const m = mid(f); return api.FEM3 && m[0] > 0; })());
    let tapped = null; for (let i = 0; i < SK().faces.length && !tapped; i++) { const f = SK().faces[i]; if (f.kind !== 'wall' || t.S().floads.some((q) => q.f === f.key)) continue; const n0 = t.S().floads.length, m = mid(f); if (!t.S().supports.every((q) => { const p = t.nodeXY(q.key); return !p || Math.hypot(p[0] - m[0], p[1] - m[1]) > 40; })) continue; /* away from a support, which Erase would take first */ t.tapScreen(m[0], m[1]); if (t.S().floads.length > n0) { tapped = t.S().floads[t.S().floads.length - 1]; tapped.at = m; } }
    ok('X in Load a tap on a face puts 5 kPa on it', !!tapped && tapped.val === 5 && !tapped.d && /^Pressure 5 kPa on a face of/.test(t.text('toast3')), t.text('toast3'));
    const tm = tapped.at; delete tapped.at;
    t.click('[data-m3="erase"]'); t.frame(); t.tapScreen(tm[0], tm[1]);
    ok('X Erase takes the pressure off the face', !t.S().floads.some((q) => q.f === tapped.f) && /^Pressure removed from a face of/.test(t.text('toast3')), t.text('toast3') + ' ' + tapped.f + ' ' + t.ui().mode + ' ' + t.S().floads.filter((q) => q.f === tapped.f).length);
    /* saved, reloaded, bad values dropped; a new case clears them */
    await t.wait(500);
    const saved = JSON.parse(t.win.localStorage.getItem('femmobile3d.v1'));
    ok('X face loads are saved', saved.floads.length === t.S().floads.length && saved.floads.some((q) => q.d));
    t.close();
    saved.floads.push({ f: 'nowhere/wall/1', val: 3 }, { f: saved.floads[0].f, val: -3 }, { f: saved.floads[0].f, val: 3, d: [0, 0, 0] }, { f: 5, val: 3 });
    t = open(O({ storage: { 'femmobile3d.v1': JSON.stringify(Object.assign(saved, { open: true })) } })); await t.wait(120);
    ok('X they come back, and saved face loads that make no sense are dropped', t.S().floads.length === saved.floads.length - 4 && t.errors.length === 0, t.S().floads.length + ' vs ' + (saved.floads.length - 4));
    t.click('#b3Params'); t.click('[data-c3="thrust"]'); ok('X with face loads on, a ready-made case asks for a second tap', t.S().floads.length > 0); t.click('[data-c3="thrust"]'); ok('X a ready-made case clears them', t.S().floads.length === 0);
    t.close();
    /* every case takes a face pressure from the selection and solves */
    for (const c of ['thrust', 'blocks', 'waves']) {
      t = open(O({ hash: '#floater' })); await t.wait(120); t.click('#b3Params'); t.click('[data-c3="' + c + '"]'); t.click('[data-x3]'); t.frame();
      t.click('[data-m3="select"]'); t.click('[data-f3="f"]'); t.click('[data-w3="box"]'); t.drag([5, 5], [t.W - 5, t.H - 5]);
      t.click('[data-m3="load"]'); t.click('[data-k3="p"]'); t.click('[data-pw="1"]'); t.setInput('w3Spd', '40'); t.click('#b3Apply');
      t.click('[data-m3="view"]'); t.click('#b3Solve'); await t.wait(50);
      ok('X ' + c + ': wind on the boxed faces solves', t.S().floads.length > 100 && !!t.ui().result && t.errors.length === 0, t.text('toast3'));
      t.close();
    }
  }

  // ---------- Y. Erase many at once: a box, or the selection; Loads, Supports or Both; Undo ----------
  {
    const snap = (t) => JSON.stringify([t.S().supports, t.S().loads, t.S().dloads, t.S().floads, t.S().gravity, t.S().water.on]);
    const onC = (t, s) => t.doc.querySelector(s).classList.contains('on');
    for (const c of ['thrust', 'blocks', 'waves']) {
      let t = open(O({ hash: '#floater' })); await t.wait(120); t.click('#b3Params'); t.click('[data-c3="' + c + '"]'); t.click('[data-x3]'); t.frame();
      const api = t.api(), M = () => api.model(), SK = () => api.skin();
      // wind on the faces in view, and a line load on a pontoon
      t.click('[data-m3="select"]'); t.click('[data-f3="f"]'); t.click('[data-w3="box"]'); t.drag([5, 5], [t.W - 5, t.H - 5]);
      t.click('[data-m3="load"]'); t.click('[data-k3="p"]'); t.click('[data-pw="1"]'); t.setInput('w3Spd', '40'); t.click('#b3Apply');
      const pm = M().members.find((m) => m.type === 'pon');
      t.click('[data-m3="select"]'); t.click('[data-f3="m"]'); t.click('[data-w3="tap"]');
      const axl = SK().axes.filter((a) => a.member === pm.id), ap = api.screen(axl[axl.length >> 1].v[1]); t.tapScreen(ap[0], ap[1]);
      t.click('[data-m3="load"]'); t.click('[data-k3="q"]'); t.setInput('load3Val', '20'); t.click('[data-d3="2-"]'); t.click('#b3Apply');
      const memKey = t.ui().sel3.L.m[0];
      if (!t.S().supports.length) { ['c1:1', 'c2:1', 'c3:1'].forEach((k) => t.S().supports.push({ key: k, type: 'water' })); t.S().supports.push({ key: 'c1:2', type: 'hold' }); }
      if (!t.S().loads.length) { t.S().loads.push({ key: 'c1:6', kind: 'F', axis: 0, val: 1 }); }
      t.click('[data-m3="view"]'); t.click('[data-m3="erase"]'); t.frame();
      const s0 = snap(t), ns = t.S().supports.length, nl = t.S().loads.length + t.S().dloads.length + t.S().floads.length;
      ok('Y ' + c + ': has supports, point loads, a line load and face loads', ns > 0 && t.S().loads.length > 0 && t.S().dloads.length > 0 && t.S().floads.length > 100);
      ok('Y ' + c + ': Erase opens on Tap and Both, with On the selection', onC(t, '[data-e3w="tap"]') && onC(t, '[data-r3w="both"]') && !t.hidden('b3RmSel') && t.hidden('b3Rm'));
      // a box round the whole floater
      t.click('[data-e3w="box"]'); const az = t.cam().az; t.drag([5, 5], [t.W - 5, t.H - 5]);
      ok('Y ' + c + ': the box marks them all and turns nothing', t.text('b3Rm') === 'Remove ' + nl + ' loads and ' + ns + ' support' + (ns === 1 ? '' : 's') && snap(t) === s0 && t.cam().az === az, t.text('b3Rm') + ' vs ' + nl + '/' + ns);
      t.frame(); if (c === 'waves') t.png('out/48-erase-box-floater.png');
      t.click('[data-r3w="sup"]'); ok('Y ' + c + ': Supports keeps only the supports', t.text('b3Rm') === 'Remove ' + ns + ' support' + (ns === 1 ? '' : 's'));
      t.click('[data-r3w="load"]'); t.click('#b3Rm');
      ok('Y ' + c + ': Loads takes every load and leaves the supports', t.S().loads.length + t.S().dloads.length + t.S().floads.length === 0 && t.S().supports.length === ns && /^Removed \d+ loads\.Undo$/.test(t.text('toast3')), t.text('toast3'));
      t.click('#b3Undo'); ok('Y ' + c + ': Undo brings them back', snap(t) === s0 && /Brought back/.test(t.text('toast3')));
      t.click('[data-r3w="both"]'); t.drag([5, 5], [t.W - 5, t.H - 5]); t.click('#b3Rm');
      ok('Y ' + c + ': Both takes loads and supports', t.S().supports.length + t.S().loads.length + t.S().dloads.length + t.S().floads.length === 0);
      t.click('#b3Undo'); ok('Y ' + c + ': and Undo brings all back', snap(t) === s0);
      t.drag([5, 5], [40, 40]); ok('Y ' + c + ': an empty box finds nothing', t.hidden('b3Rm') && /There are no loads or supports/.test(t.text('toast3')), t.text('toast3'));
      t.click('#b3RmNo'); ok('Y ' + c + ': Cancel clears it', t.hidden('b3RmNo'));
      // on the selection: a support point and the pontoon
      const sk = t.S().supports[0].key;
      t.click('[data-m3="select"]'); t.click('[data-f3="f"]'); t.click('#b3SelClr'); t.click('[data-f3="p"]'); if (!t.hidden('b3SelClr')) t.click('#b3SelClr'); t.click('[data-w3="tap"]'); t.tapNode(sk);
      t.click('[data-m3="erase"]'); t.click('#b3RmSel');
      const nAt = t.S().supports.filter((q) => q.key === sk).length + t.S().loads.filter((q) => q.key === sk).length, dAt = t.S().dloads.filter((q) => q.member === memKey).length;
      ok('Y ' + c + ': the selection marks what is on its point and the pontoon', !t.hidden('b3Rm') && /Remove/.test(t.text('b3Rm')) && nAt + dAt >= 2, t.text('b3Rm') + ' ' + nAt + ' ' + dAt);
      t.click('#b3Rm');
      ok('Y ' + c + ': Remove takes only those', !t.S().supports.some((q) => q.key === sk) && !t.S().dloads.some((q) => q.member === memKey) && t.S().floads.length > 100 && t.S().supports.length === ns - t.S().supports.length * 0 - JSON.parse(s0)[0].filter((q) => q.key === sk).length, JSON.stringify(t.S().supports));
      t.click('#b3Undo'); ok('Y ' + c + ': Undo again', snap(t) === s0);
      // Remove all and a single tap can be taken back too
      t.click('#b3ClearAll'); t.click('#b3ClearAll');
      ok('Y ' + c + ': Remove all', t.S().supports.length + t.S().floads.length === 0 && !t.S().water.on);
      t.click('#b3Undo'); ok('Y ' + c + ': Undo after Remove all brings the water back too', snap(t) === s0);
      t.click('[data-e3w="tap"]'); t.tapNode(sk); ok('Y ' + c + ': a tap still erases, with Undo', snap(t) !== s0 && !!t.doc.getElementById('b3Undo'));
      t.click('#b3Undo'); ok('Y ' + c + ': and is brought back', snap(t) === s0);
      t.click('[data-m3="view"]'); t.click('#b3Solve'); await t.wait(50);
      ok('Y ' + c + ': it solves afterwards', !!t.ui().result && t.errors.length === 0, t.text('toast3') + t.errors.join('|'));
      t.close();
    }
  }
  // ---------- T. half size while the model is moved ----------
  {
    const t = open(O()); await t.wait(40); t.click('#pl3'); await t.wait(120); t.click('[data-m3="erase"]'); t.click('[data-e3w="tap"]'); t.frame();
    const at = (k) => { const b = t.api().buffers(), s = t.surface(), w = Math.round(390 * b.rs), h = Math.round(560 * b.rs); return b.rs === (k === 'half' ? r0 / 2 : r0) && b.bw === w && b.bh === h && s.width === w && s.height === h && b.img.width === w && b.img.data.length === 4 * w * h && b.idb.length === w * h && b.zb.length === w * h && b.idb.some((v) => v > 0); };
    const r0 = t.api().buffers().rs, go = (type, x, y, o) => t.rawEv(type, 1, x, y, o), copy = () => t.api().buffers().idb.slice();
    let c0 = JSON.stringify(t.cam()); go('pointerdown', 100, 300); go('pointermove', 103, 302); ok('T a finger that hardly moves leaves the picture sharp', at('full')); go('pointermove', 130, 310); go('pointermove', 150, 320);
    ok('T while a finger turns the model the picture, its numbers and its depth are at half size', at('half') && JSON.stringify(t.cam()) !== c0); go('pointerup', 150, 320);
    ok('T and at full size as soon as it lifts', at('full')); { const a = copy(); t.frame(); const b = t.api().buffers().idb; ok('T drawn afresh at once', a.every((v, k) => v === b[k])); }
    go('pointerdown', 100, 300, { shiftKey: true }); go('pointermove', 120, 310); go('pointermove', 125, 312); ok('T the same while it is moved', at('half')); go('pointercancel', 125, 312); ok('T sharp again when the touch is cancelled', at('full'));
    go('pointerdown', 150, 280); t.rawEv('pointerdown', 2, 240, 280); go('pointermove', 140, 280); ok('T the same in a pinch', at('half')); t.rawEv('pointerup', 2, 240, 280); ok('T sharp again when one of the two fingers lifts', at('full')); go('pointermove', 180, 300); go('pointerup', 180, 300); ok('T and the finger left down changes nothing', at('full'));
    t.api().fit(); t.frame(); const key = t.S().supports[0].key, held = () => t.S().supports.some((q) => q.key === key); t.drag([100, 300], [120, 310]); t.drag([120, 310], [100, 300]); t.tapNode(key); ok('T a tap after a turn still picks its point', !held() && at('full'));
    t.click('#b3Undo'); t.click('[data-e3w="box"]'); go('pointerdown', 60, 100); go('pointermove', 80, 120); go('pointermove', 90, 130); ok('T a box is drawn over the sharp picture', !!t.ui().box3 && at('full')); go('pointercancel', 90, 130); ok('T and stays so', at('full'));
    ok('T no errors', t.errors.length === 0, t.errors.join('|')); t.close();
  }
  // ---------- S. the symbols of supports, shared with the other screens ----------
  {
    const u = open(O()); await u.wait(40);
    const Y = u.win.FEMSym, cx = u.doc.createElement('canvas').getContext('2d');
    ok('S the page has the shared symbols', !!Y && Y.TYPES.join() === 'fixed,pin,roller,guide,spring,water');
    ok('S each symbol draws, and an unknown one does not', !!Y && Y.TYPES.every((k) => Y.draw(cx, k, 50, 50, { dir: [0, 1] }) === true) && Y.draw(cx, 'blob', 50, 50) === false);
    u.click('#pl3'); await u.wait(120);
    const seen = [], d0 = Y.draw;
    Y.draw = function (c, k, x, y, o) { seen.push({ k, dir: o && o.dir }); return d0.apply(this, arguments); };
    u.frame(); Y.draw = d0;
    ok('S the thrust case draws four water springs and three mooring springs', seen.filter((q) => q.k === 'water').length === 4 && seen.filter((q) => q.k === 'spring').length === 3 && seen.length === 7, JSON.stringify(seen.map((q) => q.k)));
    ok('S every symbol has a unit direction on screen', seen.every((q) => q.dir && Math.abs(Math.hypot(q.dir[0], q.dir[1]) - 1) < 1e-9));
  }
  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('test run failed', e); process.exit(1); });
