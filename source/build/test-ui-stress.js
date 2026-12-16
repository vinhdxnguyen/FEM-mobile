// Checks of the result picker on the 2D screen: movement and the beam stresses, against hand formulas, on the built page in jsdom.
// usage: NODE_PATH=<folder with jsdom and @napi-rs/canvas>/node_modules node test-ui-stress.js
const { open } = require('./harness');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) { pass++; } else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
function near(a, b, rel) { return Math.abs(a - b) <= (rel || 1e-3) * Math.abs(b); }
const A = 28.5e-4, I = 1943e-8, c = 0.1;
(async () => {
  let t = open();
  await t.wait(120);
  ok(t.errors.length === 0, 'no load errors', t.errors);
  const sel = t.doc.getElementById('resField');
  const opts = Array.from(sel.options).map((o) => o.value + ':' + o.textContent);
  ok(opts.length === 13 && opts[0] === 'u:Movement' && /^vm:.*von Mises/.test(opts[1]), 'picker lists movement and twelve stresses', opts.join(' | '));
  ok(['top', 'low', 'ax', 'bend', 'sh', 'syy', 'szz', 'tyz', 'tzx', 'p1', 'p3'].every((id) => opts.some((o) => o.indexOf(id + ':') === 0)), 'every component is offered', opts.join(' | '));
  ok(sel.querySelector('optgroup') && /member axes/.test(sel.querySelector('optgroup').label), 'stresses grouped under the member axes', sel.querySelector('optgroup') && sel.querySelector('optgroup').label);
  ok(t.doc.getElementById('inH').value === '20', 'section depth 20 cm for the IPE 200', t.doc.getElementById('inH').value);
  const pick = (id) => { sel.value = id; sel.dispatchEvent(new t.win.Event('change', { bubbles: true })); };

  // cantilever 4 m, 10 kN at the tip
  t.api().example('cantilever'); t.click('#bSolve'); await t.wait(900);
  ok(t.ui().mode === 'result' && sel.value === 'u' && /Largest movement 52\.3 mm/.test(t.text('resMax')), 'movement shown first', t.text('resMax'));
  const sb = 40e3 * c / I, ts = 10e3 / A;      // 205.9 MPa at the root, 3.51 MPa shear
  const want = { vm: ['Largest von Mises', Math.sqrt(sb * sb + 3 * ts * ts)], top: ['Highest σxx', sb], low: ['Lowest σxx', -sb], ax: ['Largest axial σxx', 0], bend: ['Largest bending σxx', sb], sh: ['Largest shear τxy', ts], p1: ['Largest σ1', sb], p3: ['Smallest σ3', -sb] };
  const r = t.ui().result;
  for (const id of Object.keys(want)) {
    pick(id);
    const P = r.peak[id], v = id === 'low' || id === 'p3' ? P.lo : id === 'ax' ? P.v : P.hi;
    ok(t.api().cfg.field === id, 'picked ' + id);
    ok(t.text('resMax').indexOf(want[id][0]) === 0, id + ' heading', t.text('resMax'));
    ok(id === 'ax' ? Math.abs(v) < 1 : near(v, want[id][1]), id + ' value', v + ' vs ' + want[id][1]);
    const at = (id === 'low' || id === 'p3' ? P.loAt : id === 'ax' ? P.vAt : P.hiAt);
    if (id !== 'ax' && id !== 'sh') ok(at && Math.abs(at.el.sm[at.k][0]) < 1e-9, id + ' peaks at the clamped root', at && at.el.sm[at.k][0]);
    t.texts.length = 0; t.api().ui.anim = 1; t.click('#bReplay'); await t.wait(800);
    ok(t.texts.some((s) => /MPa/.test(s)), id + ' legend in MPa', t.texts.join('|'));
  }
  t.png('out/stress-01-cantilever-p3.png');
  // near the free end the bending is small, so the shear sets the principal stresses at the centre line: σ1 = -σ3 = τ
  const tipEl = r.elems.reduce((a, e) => (e.sm[e.sm.length - 1][0] > a.sm[a.sm.length - 1][0] ? e : a)), tipS = tipEl.ss[tipEl.ss.length - 1];
  ok(near(tipS.p1, ts, 1e-6) && near(tipS.p3, -ts, 1e-6), 'at the free end σ1 and σ3 are plus and minus the shear', tipS.p1 + ' ' + tipS.p3 + ' vs ' + ts);
  // the components a beam does not have: a short reason, and the picture stays as it was
  for (const [id, re] of [['syy', /σyy is zero in a beam/], ['szz', /σzz is zero here.*x-y plane/], ['tyz', /τyz is zero here/], ['tzx', /τzx is zero here/]]) {
    pick('sh'); pick(id);
    ok(t.api().cfg.field === 'sh' && sel.value === 'sh', id + ' keeps the shear picture', t.api().cfg.field + ' ' + sel.value);
    ok(re.test(t.text('toastText')), id + ' says why it is zero', t.text('toastText'));
  }
  pick('vm'); await t.wait(50); t.png('out/stress-02-cantilever-vm.png');
  ok(/206 MPa/.test(t.text('resMax')), 'von Mises 206 MPa shown', t.text('resMax'));
  pick('low'); t.texts.length = 0; t.click('#bReplay'); await t.wait(800);
  ok(t.texts.indexOf('0') >= 0 && t.texts.some((s) => /^-206$/.test(s)) && t.texts.some((s) => /MPa, plus in tension/.test(s)), 'a signed result has a legend from -206 through 0 to 206', t.texts.join('|'));
  t.png('out/stress-03-cantilever-low.png');
  // the details sheet lists every stress
  t.click('#bDetails');
  const det = t.text('detBody');
  ok(/Largest von Mises206/.test(det) && /Lowest σxx-206/.test(det) && /Largest shear τxy3\.51/.test(det) && /Smallest σ3-206/.test(det) && /σyy, σzz, τyz and τzx are zero/.test(det.replace(/\s+/g, ' ')) && /W = 2I\/h = 194\.3 cm/.test(det), 'details list the stresses', det.slice(det.indexOf('Stresses'), det.indexOf('Stresses') + 300));
  t.click('#details [data-close]');
  // tap the root: the bubble shows the stress and the inner forces
  pick('bend'); t.texts.length = 0;
  t.tapWorld([0.02, 0]);
  ok(t.ui().readout && t.ui().readout[0] === 0, 'tap reads the root', JSON.stringify(t.ui().readout));
  ok(t.texts.some((s) => /^σxx bending part M\/W 206 MPa$/.test(s)) && t.texts.some((s) => /^bending moment 40\.0 kN·m$/.test(s)) && t.texts.some((s) => /^shear force 10\.0 kN$/.test(s)) && t.texts.some((s) => /^axial force 0 kN$/.test(s)), 'bubble shows stress, moment, shear and axial force', t.texts.join('|'));
  t.png('out/stress-04-readout.png');
  // the choice is kept, and a new solve keeps it
  ok(JSON.parse(t.win.localStorage.getItem('femmobile.v1')).cfg.field === 'bend', 'choice saved');
  t.click('#tools button[data-mode="draw"]'); t.click('#bSolve');
  ok(t.api().cfg.field === 'bend' && /^Largest bending σxx 206 MPa/.test(t.text('resMax')), 'a new solve keeps the chosen result', t.text('resMax'));
  // the section depth: with I kept, a deeper section puts its outer fibre further out
  t.setInput('inH', 40, 'change');
  ok(/^Largest bending σxx 412 MPa/.test(t.text('resMax')), 'depth 40 cm doubles the outer-fibre stress', t.text('resMax'));
  ok(t.doc.getElementById('preset').value === '-1', 'own depth shows as custom values');
  // a preset sets its depth
  const ps = t.doc.getElementById('preset'); ps.value = '1'; ps.dispatchEvent(new t.win.Event('change', { bubbles: true }));
  ok(t.api().cfg.h === 10 && t.doc.getElementById('inH').value === '10', 'tube preset sets 10 cm', t.api().cfg.h);
  ok(/^Largest bending σxx 717 MPa/.test(t.text('resMax')), 'tube: 40 kN·m × 5 cm / 279 cm⁴ = 717 MPa', t.text('resMax'));
  t.close();

  // portal frame: the 5 kN/m beam and the sway load; axial stresses come out in tension and compression
  t = open(); await t.wait(120);
  t.api().example('portal'); t.click('#bSolve'); await t.wait(50);
  const R = t.ui().result, sel1 = t.doc.getElementById('resField');
  ok(R.peak.ax.lo < 0, 'portal columns in compression', R.peak.ax.lo);
  const ry = R.reactions.map((q) => q.ry), mostC = -Math.max.apply(null, ry) * 1e3 / A;
  ok(near(R.peak.ax.lo, mostC, 1e-6), 'most compressed column carries the larger vertical reaction over A', R.peak.ax.lo + ' vs ' + mostC);
  sel1.value = 'ax'; sel1.dispatchEvent(new t.win.Event('change', { bubbles: true }));
  await t.wait(50); t.png('out/stress-05-portal-axial.png');
  sel1.value = 'vm'; sel1.dispatchEvent(new t.win.Event('change', { bubbles: true }));
  await t.wait(50); t.png('out/stress-06-portal-vm.png');
  ok(t.errors.length === 0, 'no errors', t.errors);
  t.close();

  // a sketch saved before the depth existed, with values of its own: 20 cm is used and the app says so once
  t = open({ storage: { 'femmobile.v1': JSON.stringify({ S: { prims: [], supports: [], ploads: [], dloads: [], nextId: 1 }, cfg: { E: 200, A: 10, I: 500, rho: 7800, grid: 0.5 } }) } });
  await t.wait(120);
  ok(t.api().cfg.h === 20 && t.api().cfg.hSet === false, 'old custom values: depth unknown', JSON.stringify(t.api().cfg));
  t.api().example('cantilever'); t.click('#bSolve');
  const sel2 = t.doc.getElementById('resField'); sel2.value = 'vm'; sel2.dispatchEvent(new t.win.Event('change', { bubbles: true }));
  ok(/No section depth was saved/.test(t.text('toastText')) && t.api().cfg.hSet === true, 'says once that 20 cm is used', t.text('toastText'));
  t.close();
  // and one that matches a preset takes the preset's depth
  t = open({ storage: { 'femmobile.v1': JSON.stringify({ S: { prims: [], supports: [], ploads: [], dloads: [], nextId: 1 }, cfg: { E: 70, A: 5.64, I: 20.8, rho: 2700, grid: 0.5 } }) } });
  await t.wait(120);
  ok(t.api().cfg.h === 5 && t.api().cfg.hSet === true, 'old preset values: the preset depth', JSON.stringify(t.api().cfg));
  t.close();

  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('test run failed', e); process.exit(1); });
