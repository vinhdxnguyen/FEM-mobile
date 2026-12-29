// The colour range and the unit of the results: the shared helper, the colours beyond a range set by hand, the values read with a tap,
// and the units kept for the next visit, on the 2D, the plates, shells and solids, and the floater screens.
// usage: NODE_PATH=<folder with jsdom and @napi-rs/canvas>/node_modules node test-ui-range.js
const H2 = require('./harness'), HS = require('./harnessS'), H3 = require('./harness3d');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
const near = (a, b, r) => Math.abs(a - b) <= (r || 1e-9) * Math.max(1e-12, Math.abs(a), Math.abs(b));
function change(t, id, v) { const s = t.doc.getElementById(id); s.value = v; s.dispatchEvent(new t.win.Event('change', { bubbles: true })); }
function setRange(t, pre, a, b) { t.doc.getElementById(pre + 'Min').value = String(a); t.doc.getElementById(pre + 'Max').value = String(b); t.doc.getElementById(pre + 'Max').dispatchEvent(new t.win.Event('change', { bubbles: true })); }
async function until(fn, ms) { const t0 = Date.now(); while (Date.now() - t0 < (ms || 20000)) { if (fn()) return true; await new Promise((r) => setTimeout(r, 15)); } return false; }

(async () => {
  /* ---------- the helper ---------- */
  let t = H2.open(); await t.wait(100);
  const R = t.win.FEMRange;
  ok(R.t(-5, [0, 10]) === 0 && R.t(15, [0, 10]) === 1 && R.t(2.5, [0, 10]) === 0.25 && R.t(0, [-4, 4]) === 0.5, 'values beyond the range take the end colours');
  ok(JSON.stringify(R.auto(true, -3, 5)) === '[-5,5]' && JSON.stringify(R.auto(false, 1, 7)) === '[0,7]' && JSON.stringify(R.auto(false, 0, 0)) === '[0,1]', 'the full range: symmetric for a signed result, from 0 otherwise');
  ok(R.factor('u', 'mm') === 1e3 && R.factor('u', 'm') === 1 && R.factor('s', 'MPa') === 1e-6 && R.factor('s', 'kPa') === 1e-3 && R.factor('s', 'Pa') === 1, 'unit factors');
  ok(R.unitOk('s', 'GPa') === 'MPa' && R.unitOk('u', undefined) === 'mm' && R.unitOk('u', 'm') === 'm', 'an unknown unit falls back to mm or MPa');
  ok(R.fmt(205.9e6, 's', 'Pa') === '205,900,000 Pa' && R.fmt(205.9e6, 's', 'kPa') === '205,900 kPa' && R.fmt(0.0523, 'u', 'm') === '0.0523 m', 'numbers in each unit', R.fmt(205.9e6, 's', 'Pa') + ' ' + R.fmt(0.0523, 'u', 'm'));
  const E1 = R.ends({ k: 1e-6, R: [-100e6, 100e6], d: [-200e6, 50e6] });
  ok(E1.lo === '≤ -100' && E1.hi === '100' && E1.zero === 0.5 && E1.out, 'a mark only at the end with values beyond it', JSON.stringify(E1));

  /* ---------- 2D: the cantilever, 205.9 MPa at the root ---------- */
  t.api().example('cantilever'); t.click('#bSolve'); await t.wait(900); t.ui().anim = 1;
  change(t, 'resField', 'bend');
  ok(!t.hidden('rgRangeBtn') && t.hidden('rgRange'), '2D the Range button shows, the row stays closed');
  t.click('#rgRangeBtn'); ok(!t.hidden('rgRange') && t.doc.getElementById('rgMax').value === '205.9', '2D the range row opens with the full range', t.doc.getElementById('rgMax').value);
  ok(t.doc.getElementById('rgRange').tagName === 'FORM' && t.doc.getElementById('rgApply').type === 'submit' && t.doc.getElementById('rgMin').getAttribute('enterkeyhint') === 'go', '2D the row is a form: Apply and the Go key both apply it');
  // typed with no change event, Apply applies it; Go on the keyboard (a form submit) too; a minus and a comma are read
  t.doc.getElementById('rgMin').value = '\u221250'; t.doc.getElementById('rgMax').value = '150,5'; t.click('#rgApply');
  ok(JSON.stringify(t.ui().ranges.bend) === JSON.stringify([-50e6, 150.5e6]), '2D Apply sets the range, reading a long minus and a decimal comma', JSON.stringify(t.ui().ranges.bend));
  t.doc.getElementById('rgMin').value = '-20'; t.doc.getElementById('rgMax').value = '60';
  const ev = new t.win.Event('submit', { bubbles: true, cancelable: true }); t.doc.getElementById('rgRange').dispatchEvent(ev);
  ok(ev.defaultPrevented && JSON.stringify(t.ui().ranges.bend) === JSON.stringify([-20e6, 60e6]), '2D the Go key applies it and the page does not reload', JSON.stringify(t.ui().ranges.bend));
  t.doc.getElementById('rgMin').value = '90'; t.doc.getElementById('rgMax').value = '10'; t.click('#rgApply');
  ok(/has to be above/.test(t.text('toastText')) && t.doc.getElementById('rgMin').value === '-20' && JSON.stringify(t.ui().ranges.bend) === JSON.stringify([-20e6, 60e6]), '2D Apply refuses a range the wrong way round and refills the boxes', t.text('toastText'));
  t.click('#rgFull'); ok(!t.ui().ranges.bend, '2D Full range clears it');
  // pixel colours along the member: beyond a range set by hand the colour no longer changes
  const cv = t.doc.getElementById('cv'), g = cv.getContext('2d');
  const px = (x) => { const el = t.ui().result.elems.find((e) => e.sm.some((q) => Math.abs(q[0] - x) < 0.06)), q = el.sm.reduce((a, c) => (Math.abs(c[0] - x) < Math.abs(a[0] - x) ? c : a)), sc = t.ui().scale * t.ui().anim, s = t.w2s([q[0] + q[2] * sc, q[1] + q[3] * sc]); return Array.from(g.getImageData(Math.round(s[0] * 2), Math.round(s[1] * 2), 1, 1).data).slice(0, 3).join(); };
  t.api().draw(); const full = [px(0.4), px(0.8)];
  ok(full[0] !== full[1], '2D at full range the colour changes along the member', full.join(' | '));
  setRange(t, 'rg', 0, 100); t.api().draw();
  const cut = [px(0.4), px(0.8), px(3.6)];
  ok(cut[0] === cut[1] && cut[0] !== cut[2], '2D above the top of the range the colour stays the end colour', cut.join(' | '));
  t.texts.length = 0; t.api().draw();
  ok(t.texts.indexOf('≥ 100 MPa') >= 0 && t.texts.indexOf('0') >= 0 && t.texts.some((q) => /range set by hand/.test(q)), '2D legend ends at ≥ 100 MPa', t.texts.join('|'));
  // the unit: kPa everywhere
  change(t, 'rgUnit', 'kPa');
  ok(/^Largest bending σxx 205,8\d\d kPa$/.test(t.text('resMax')) && t.doc.getElementById('rgMax').value === '100000', '2D readout and boxes in kPa', t.text('resMax') + ' ' + t.doc.getElementById('rgMax').value);
  t.texts.length = 0; t.tapWorld([0.02, 0]);
  ok(t.texts.some((q) => /^σxx bending part M\/W 205,8\d\d kPa$/.test(q)), '2D a tap reads the stress in kPa', t.texts.join('|'));
  t.click('#bDetails'); ok(/<th>kPa<\/th>/.test(t.doc.getElementById('detBody').innerHTML) && /Largest bending σxx205,8\d\d/.test(t.text('detBody')), '2D Details in kPa'); t.click('#details [data-close]');
  change(t, 'resField', 'u');
  ok(t.doc.getElementById('rgUnit').value === 'mm' && Array.from(t.doc.getElementById('rgUnit').options).map((o) => o.value).join() === 'mm,m', '2D movement offers mm and m');
  change(t, 'rgUnit', 'm');
  ok(t.text('resMax') === 'Largest movement 0.0523 m', '2D movement in m', t.text('resMax'));
  t.texts.length = 0; t.tapWorld([4, 0]); ok(t.texts.some((q) => /^moved 0\.05\d+ m$/.test(q)), '2D a tap reads the movement in m', t.texts.join('|'));
  t.click('#bDetails'); ok(/class="big">0\.0523 m</.test(t.doc.getElementById('detBody').innerHTML), '2D Details movement in m'); t.click('#details [data-close]');
  const saved = JSON.parse(t.win.localStorage.getItem('femmobile.v1'));
  ok(saved.cfg.unitU === 'm' && saved.cfg.unitS === 'kPa', '2D units saved', JSON.stringify([saved.cfg.unitU, saved.cfg.unitS]));
  ok(!!t.ui().ranges.bend, '2D the bending range is kept while the result is open');
  t.click('#bMenu'); t.click('[data-ex="portal"]'); ok(!Object.keys(t.ui().ranges).length, '2D a new example starts at full range');
  ok(t.errors.length === 0, '2D no errors', t.errors);
  t.close();
  t = H2.open({ storage: { 'femmobile.v1': JSON.stringify(saved) } }); await t.wait(100);
  t.api().example('cantilever'); t.click('#bSolve'); await t.wait(900);
  ok(t.text('resMax') === 'Largest movement 0.0523 m', '2D units kept on the next visit', t.text('resMax'));
  t.close();
  t = H2.open({ storage: { 'femmobile.v1': JSON.stringify({ S: saved.S, cfg: Object.assign({}, saved.cfg, { unitU: 'furlong', unitS: 7 }) }) } }); await t.wait(100);
  ok(t.api().cfg.unitU === 'mm' && t.api().cfg.unitS === 'MPa', '2D a broken saved unit falls back');
  t.close();

  /* ---------- plates, shells and solids: the plate ---------- */
  t = HS.open({ storage: { 'femmobile3s.v1': JSON.stringify({ v: 1, id: 'plate', open: true, level: 0, mesh: false, field: 'vm' }) } }); await t.wait(20);
  t.api().solve(); await until(() => !!t.ui().result && !t.api().busy()); t.frame();
  const FT = () => Array.from(t.api().tints());
  let ft = FT(), top = t.ui().rg.cur().R[1];
  ok(Math.max(...ft) === 1 && ft.every((x) => x >= 0 && x <= 1), '3D von Mises colours span the full range');
  t.click('#rgSRangeBtn'); setRange(t, 'rgS', top * 0.25e-6, top * 0.5e-6); t.frame();
  ft = FT(); const n0 = ft.filter((x) => x === 0).length, n1 = ft.filter((x) => x === 1).length;
  ok(n0 > 0 && n1 > 0 && ft.every((x) => x >= 0 && x <= 1), '3D values beyond both ends take the end colours', n0 + ' ' + n1);
  ok(t.texts.slice(-14).some((q) => q.indexOf('≤ ') === 0) && t.texts.slice(-14).some((q) => q.indexOf('≥ ') === 0 && / MPa$/.test(q)), '3D legend marks both ends', t.texts.slice(-14).join('|'));
  change(t, 'rgSUnit', 'Pa');
  ok(/^Largest stress [\d,]+ Pa$/.test(t.text('resSMax')), '3D readout in Pa', t.text('resSMax'));
  const at = t.ui().result.maxUAt;
  // away from the pin, whose own tap turns the view to it
  const far = () => { const b = t.api().pin().box, X = t.ex().model.X.length / 3; for (let i = 0; i < X; i++) { const p = t.api().screen(i); if (t.api().visible(i) && b.every((q) => p[0] < q[0] - 9 || p[0] > q[2] + 9 || p[1] < q[1] - 9 || p[1] > q[3] + 9)) return i; } return -1; };
  const pf = far(); { const p = t.api().screen(pf); t.tapScreen(p[0], p[1]); t.frame(); ok(t.texts.slice(-14).some((q) => /^von Mises [\d,]+ Pa$/.test(q)), '3D a tap reads the stress in Pa', t.texts.slice(-14).join('|')); }
  change(t, 'resSField', 'u'); change(t, 'rgSUnit', 'm');
  ok(/^Largest movement [\d.e-]+ m$/.test(t.text('resSMax')), '3D movement in m', t.text('resSMax'));
  if (t.api().visible(at)) { t.frame(); ok(t.texts.slice(-14).some((q) => /^[\d.e-]+ m$/.test(q)) && t.texts.slice(-14).some((q) => / Pa$/.test(q)), '3D the tap shows m and Pa', t.texts.slice(-14).join('|')); }
  t.click('#bSDetails'); const dS = t.doc.getElementById('detSBody').innerHTML;
  ok(/class="big">[\d.e-]+ m</.test(dS) && /class="big">[\d,]+ Pa</.test(dS) && /<th>Pa<\/th>/.test(dS), '3D Details in m and Pa'); t.click('#detailsS [data-xs]');
  const sS = JSON.parse(t.win.localStorage.getItem('femmobile3s.v1'));
  ok(sS.unitU === 'm' && sS.unitS === 'Pa', '3D units saved', JSON.stringify([sS.unitU, sS.unitS]));
  ok(!!t.ui().ranges.vm, '3D the von Mises range is kept');
  t.api().pick('roof'); ok(!Object.keys(t.ui().ranges).length, '3D another example starts at full range');
  ok(t.errors.length === 0, '3D no errors', t.errors);
  t.close();
  t = HS.open({ storage: { 'femmobile3s.v1': JSON.stringify(Object.assign({}, sS, { unitS: 'bar' })) } }); await t.wait(20);
  ok(t.S().unitU === 'm' && t.S().unitS === 'MPa', '3D saved units read back, a broken one falls back', t.S().unitU + ' ' + t.S().unitS);
  t.close();

  /* ---------- the floater ---------- */
  t = H3.open(); await t.wait(60);
  if (!t.ui().on) { t.click('#pl3'); await t.wait(80); }
  t.click('#b3Solve'); t.ui().anim = 1;
  change(t, 'res3Field', 'xx'); t.frame();
  const ss = t.ui().ss, m = Math.max(-ss.lo, ss.hi);
  t.click('#rg3RangeBtn'); setRange(t, 'rg3', -0.2 * m * 1e-6, 0.2 * m * 1e-6); t.frame();
  const T = t.api().tints(), a = -0.2 * m, b = 0.2 * m;
  ok(Array.from(ss.v).every((v, i) => Math.abs(T[i] - Math.min(1, Math.max(0, (v - a) / (b - a)))) < 1e-5), 'floater every surface point takes its colour from the range, clamped at the ends');
  ok(t.texts.slice(-20).some((q) => q.indexOf('≤ ') === 0) && t.texts.slice(-20).some((q) => q.indexOf('≥ ') === 0) && t.texts.slice(-20).indexOf('0') >= 0, 'floater legend marks both ends with 0 in the middle', t.texts.slice(-20).join('|'));
  change(t, 'rg3Unit', 'kPa');
  ok(/^σxx -[\d,.]+ to [\d,.]+ kPa$/.test(t.text('res3Max')), 'floater readout in kPa', t.text('res3Max'));
  t.tapNode('c0:6'); ok(/σxx -?[\d,.e-]+ kPa round the wall here/.test(t.text('toast3')), 'floater a tap reads the stress in kPa', t.text('toast3'));
  change(t, 'res3Field', 'u'); change(t, 'rg3Unit', 'm');
  ok(/^(Largest movement|Bending up to) [\d.e-]+ m$/.test(t.text('res3Max')), 'floater movement in m', t.text('res3Max'));
  t.tapNode('c0:6'); ok(/moves [\d.e-]+ m/.test(t.text('toast3')), 'floater a tap reads the movement in m', t.text('toast3'));
  setRange(t, 'rg3', 0, t.ui().maxShown * 0.5); ok(!!t.ui().ranges.u, 'floater a movement range is set');
  t.click('#t3Elastic'); ok(!t.ui().ranges.u && /^(Largest movement|Bending up to) [\d.e-]+ m$/.test(t.text('res3Max')), 'floater Bending only goes back to its own full range', t.text('res3Max'));
  t.click('#b3Details'); const d3 = t.doc.getElementById('det3Body').innerHTML;
  ok(/class="big">[\d.e-]+ m</.test(d3) && /Lowest kPa/.test(d3) && /Stress kPa/.test(d3), 'floater Details in m and kPa'); t.click('#details3 [data-x3]');
  const s3 = JSON.parse(t.win.localStorage.getItem('femmobile3d.v1'));
  ok(s3.unitU === 'm' && s3.unitS === 'kPa', 'floater units saved', JSON.stringify([s3.unitU, s3.unitS]));
  ok(t.errors.length === 0, 'floater no errors', t.errors);
  t.close();
  t = H3.open({ storage: { 'femmobile3d.v1': JSON.stringify(s3) } }); await t.wait(60);
  ok(t.S().unitU === 'm' && t.S().unitS === 'kPa', 'floater units read back');
  t.close();

  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
