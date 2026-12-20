// Checks the wind turbine example: the rotor grown to blades of 117 m, a shaft, the nacelle as a mass and a tapered steel tower,
// each part in its own kind of element, with the tower as beams or as solid cells. The model both ways at its three levels, its
// answers against beam theory, the balance of moments that a warped shell element must keep, its modes, and its place on the page.
'use strict';
const F = require('../src/core3s.js'), X = require('../src/models3s.js'), H = require('./harnessS.js');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
function near(a, b, rel, name) { ok(Math.abs(a - b) <= rel * Math.abs(b) + 1e-12, name, 'got ' + a + ' want ' + b); }
async function until(f) { for (let i = 0; i < 3000; i++) { if (f()) return true; await new Promise((r) => setTimeout(r, 20)); } return false; }
const HT = 130, STEEL_RHO = 7850, SHELLS = [744, 3456, 6432], HUB = [24, 192, 450], TOWER = [384, 960, 1920], BEAMS = [8, 16, 24];

// ---------- 1. the list knows the parts ----------
{
  const it = X.LIST.filter((x) => x.id === 'turbine')[0];
  ok(it && it.title === 'Wind turbine' && it.opts.length === 1 && it.opts[0].key === 'tower' && it.opts[0].choices.map((c) => c[0]).join() === 'beam,solid', 'the turbine is in the list, with a choice for its tower');
  ok(it.parts.map((p) => p.join(':')).join() === 'Blades:Plates,Hub:Solid cells,Shaft:Beam,Nacelle:Mass', 'and names the kind of its other parts');
  ok(X.build('turbine', 0).opt.tower === 'beam' && X.build('turbine', 0, { tower: 'solid' }).opt.tower === 'solid' && X.build('turbine', 0, { tower: 'paper', roof: 1 }).opt.tower === 'beam', 'a choice that is not offered falls back to the first one');
  ok(X.LIST.filter((x) => x.opts).length === 1 && JSON.stringify(X.build('plate', 1).opt) === '{}', 'the other examples have no such choice');
}

// ---------- 2. the model, both ways, at the three levels ----------
function towerVolume() { let v = 0; const N = 2000; for (let i = 0; i < N; i++) { const a = (i + 0.5) / N, D = 10 - 3.5 * a, t = 0.06 - 0.03 * a; v += Math.PI * (D - t) * t * HT / N; } return v; }
[0, 1, 2].forEach((lv) => ['beam', 'solid'].forEach((tw) => {
  const ex = X.build('turbine', lv, { tower: tw }), m = ex.model, tag = tw + ' tower, level ' + lv + ': ', solid = tw === 'solid';
  const beams = m.lines.filter((l) => l.kind === 'beam').length;
  ok(m.kind === 'shell' && m.conn.length / 4 === SHELLS[lv] && F.nSolids(m) === HUB[lv] + (solid ? TOWER[lv] : 0) && beams === (solid ? 1 : BEAMS[lv] + 1), tag + 'plates, solid cells and beams are counted as planned', m.conn.length / 4 + ' ' + F.nSolids(m) + ' ' + beams);
  ok(ex.mats.length === 4 && !!ex.mats[3].fixed === solid && m.points.length === 1 && m.points[0].n === ex.top && m.points[0].m === 630e3, tag + 'the nacelle is one mass at the top of the tower');
  near(m.X[3 * ex.top + 2], HT, 1e-12, tag + 'the tower is 130 m high');
  // every cell is the right way round; the cells of the tower hold the steel of the round tube
  let bad = 0, vt = 0; const sc = m.solids.conn, em = m.solids.emat;
  for (let e = 0; e < sc.length / 8; e++) {
    const P = []; for (let k = 0; k < 8; k++) P.push([m.X[3 * sc[8 * e + k]], m.X[3 * sc[8 * e + k] + 1], m.X[3 * sc[8 * e + k] + 2]]);
    const a = [P[1][0] - P[0][0], P[1][1] - P[0][1], P[1][2] - P[0][2]], b = [P[3][0] - P[0][0], P[3][1] - P[0][1], P[3][2] - P[0][2]], c = [P[4][0] - P[0][0], P[4][1] - P[0][1], P[4][2] - P[0][2]];
    const v = a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
    if (!(v > 0)) bad++;
    if (em[e] === 1) vt += F.solidK(F.elemX({ X: m.X, conn: sc, kind: 'solid' }, e, 8), 1, 0.3).vol;
  }
  ok(bad === 0, tag + 'every solid cell is the right way round', bad);
  if (solid) near(vt, towerVolume(), 2e-3, tag + 'the many-sided tower holds the steel of the round one');
  ok(ex.regions.some((r) => r.name === 'Tower foot' && r.sup.length > 0) && ex.regions.filter((r) => /^Tip /.test(r.name)).length === 3 && ex.regions.some((r) => r.name === 'Tower') === !solid, tag + 'the foot can be held and the tips loaded');
}));

// ---------- 3. a warped shell element must not resist being turned as a whole ----------
{
  const Xe = Float64Array.from([0, 0, 0.05, 2, 0, -0.05, 2.1, 1.5, 0.06, -0.1, 1.4, -0.06]), k = F.shellK(Xe, 210e9, 0.3, 0.02).K;
  ok(F.shellK(Xe, 210e9, 0.3, 0.02).f.warp > 0.04, 'the trial element is warped');
  let worst = 0, scale = 0; for (let i = 0; i < 576; i++) scale = Math.max(scale, Math.abs(k[i]));
  [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0.3, -0.5, 0.8]].forEach((om) => {
    const u = new Float64Array(24);
    for (let i = 0; i < 4; i++) { const r = [Xe[3 * i] - 0.7, Xe[3 * i + 1] + 0.4, Xe[3 * i + 2] - 3]; u[6 * i] = om[1] * r[2] - om[2] * r[1]; u[6 * i + 1] = om[2] * r[0] - om[0] * r[2]; u[6 * i + 2] = om[0] * r[1] - om[1] * r[0]; u[6 * i + 3] = om[0]; u[6 * i + 4] = om[1]; u[6 * i + 5] = om[2]; }
    for (let i = 0; i < 24; i++) { let s = 0; for (let j = 0; j < 24; j++) s += k[i * 24 + j] * u[j]; worst = Math.max(worst, Math.abs(s)); }
  });
  ok(worst < 1e-8 * scale, 'a warped element gives no force when it is turned as a whole', worst / scale);
}

// ---------- 4. the answers ----------
const tolTop = { beam: [0.02, 0.01, 0.01], solid: [0.025, 0.015, 0.015] }, tolTip = [0.09, 0.04, 0.03], runs = {};
[0, 1, 2].forEach((lv) => ['beam', 'solid'].forEach((tw) => {
  const ex = X.build('turbine', lv, { tower: tw }), cfg = X.defaults(ex), r = X.run(ex, cfg), m = ex.model, tag = tw + ' tower, level ' + lv + ': ';
  ok(r.ok && r.checks.length === 2, tag + 'it solves and shows two checks', r.error);
  if (!r.ok) return;
  runs[tw + lv] = { top: r.checks[0].fe, tip: r.checks[1].fe };
  ok(Math.abs(r.checks[0].diff) < tolTop[tw][lv], tag + 'the tower top moves as beam theory says', (r.checks[0].diff * 100).toFixed(2) + ' %');
  ok(Math.abs(r.checks[1].diff) < tolTip[lv] && r.checks[1].diff > 0, tag + 'the tips move as beam theory says, a little more for the give of the hub', (r.checks[1].diff * 100).toFixed(2) + ' %');
  // the foot carries the thrust and its moment: 3 forces of 2 kN at 130 m above it
  let fy = 0, mx = 0, my = 0, mz = 0; const nn = m.X.length / 3;
  for (let i = 0; i < nn; i++) { const x = m.X[3 * i], y = m.X[3 * i + 1], z = m.X[3 * i + 2], f = [r.R[6 * i], r.R[6 * i + 1], r.R[6 * i + 2]]; fy += f[1]; mx += y * f[2] - z * f[1] + r.R[6 * i + 3]; my += z * f[0] - x * f[2] + r.R[6 * i + 4]; mz += x * f[1] - y * f[0] + r.R[6 * i + 5]; }
  near(fy, -6000, 1e-4, tag + 'the foot carries the thrust');
  near(mx, 6000 * HT, 1e-4, tag + 'and the whole moment of the thrust about the foot');
  ok(Math.abs(my) < 1e-4 * 6000 * HT && Math.abs(mz) < 1e-4 * 6000 * HT, tag + 'with no moment about the other two axes', my + ' ' + mz);
  ok(r.solid6 && r.maxVm > 0 && isFinite(r.maxVm), tag + 'the solid cells have their stresses');
}));
[0, 1, 2].forEach((lv) => { const a = runs['beam' + lv], b = runs['solid' + lv]; if (!a || !b) return; near(b.top, a.top, 0.02, 'level ' + lv + ': the tower top moves alike with beams and with solid cells'); near(b.tip, a.tip, 2e-3, 'level ' + lv + ': and so do the blade tips'); });
{
  // the tower wall typed for the beams: twice the wall, about half the movement, and the check follows
  const ex = X.build('turbine', 1, { tower: 'beam' }), cfg = X.defaults(ex), r1 = X.run(ex, cfg); cfg.mats[3].t *= 2; const r2 = X.run(ex, cfg);
  ok(r2.ok && r2.checks.length === 2 && Math.abs(r2.checks[0].diff) < 0.01 && r2.checks[0].fe < 0.52 * r1.checks[0].fe && r2.checks[0].fe > 0.48 * r1.checks[0].fe, 'a tower wall twice as thick moves about half as far, and theory follows', r2.checks[0].fe / r1.checks[0].fe);
  cfg.mats[3].t /= 2; cfg.sup['Tower foot'] = 'free'; ok(!X.run(ex, cfg).ok, 'with the foot let go it does not solve');
  const c3 = X.defaults(ex); c3.loads[0].v = 5e3; const r3 = X.run(ex, c3); ok(r3.ok && r3.checks.length === 0, 'unequal tip forces solve and claim no textbook answer');
  // its own weight: the load is the weight of all its parts
  const c4 = X.defaults(ex); c4.g = 1; c4.loads.forEach((l) => { l.v = 0; }); const r4 = X.run(ex, c4), md = X.runModes(ex, X.defaults(ex), 1);
  ok(r4.ok && md.ok, 'it solves under its own weight'); if (r4.ok && md.ok) near(-r4.load[2], md.mass * 9.81, 1e-6, 'and the load is the weight of blades, hub, shaft, nacelle and tower');
  if (md.ok) ok(md.mass > 2.3e6 && md.mass < 2.6e6, 'which is about 2,500 t', md.mass);
  // a softer steel typed for the tower counts for beams and for solid cells alike
  ['beam', 'solid'].forEach((tw) => {
    const e2 = X.build('turbine', 0, { tower: tw }), a = X.defaults(e2), ra = X.run(e2, a), b = X.defaults(e2); b.mats[3].E /= 2; const rb = X.run(e2, b);
    ok(rb.ok && rb.checks.length === 2 && Math.abs(rb.checks[0].diff) < 0.025 && rb.checks[0].fe > 1.9 * ra.checks[0].fe && rb.checks[0].fe < 2.1 * ra.checks[0].fe, tw + ' tower: half the stiffness of its steel, twice the movement of its top', rb.checks[0].fe / ra.checks[0].fe);
  });
}

// ---------- 5. the modes ----------
function modes(tw, lv, want) {
  const ex = X.build('turbine', lv, { tower: tw }), bc = X.conditions(ex, X.defaults(ex)), st = F.modesBegin(ex.model, bc.fix, want); let r;
  if (!st.ok) return { ok: false };
  do { r = F.modesRound(st); } while (!r);
  const res = F.modesEnd(st); return { ok: res.ok !== false, f: res.modes.map((q) => q.f), rounds: st.it, settled: st.conv };
}
{
  const b6 = modes('beam', 0, 6), s6 = modes('solid', 0, 6), s10 = modes('solid', 0, 10), b1 = modes('beam', 1, 6), s1 = modes('solid', 1, 6);
  ok(b6.ok && b6.settled && b6.rounds <= 12, 'the modes settle with the tower as beams', b6.rounds);
  ok(s6.ok && s6.settled && s6.rounds <= 25 && s10.settled && s10.rounds <= 25, 'and with the tower as solid cells, whose thin cells set the first shift far too high', s6.rounds + ' ' + s10.rounds);
  ok(s6.f.every((f, i) => Math.abs(f - s10.f[i]) < 1e-4 * s10.f[i]), 'six modes asked for are the first six of ten', s6.f.join(' ') + ' | ' + s10.f.join(' '));
  ok(b6.f.every((f, i) => Math.abs(f - s6.f[i]) < 0.01 * f), 'beams and solid cells give the same frequencies within 1 %', b6.f.join(' ') + ' | ' + s6.f.join(' '));
  ok(Math.abs(b6.f[2] - b6.f[0]) < 0.02 * b6.f[0] && b6.f[3] > 3 * b6.f[0], 'the first three modes are the three blades flapping, the tower follows well above', b6.f.join(' '));
  const s20 = modes('solid', 0, 20), fl = (() => { const ex = X.build('turbine', 0, { tower: 'solid' }), md = X.runModes(ex, X.defaults(ex), 20); return md.ok ? md.modes.filter((q) => q.rigid).length : -1; })();
  ok(s20.settled && s10.f.every((f, i) => Math.abs(f - s20.f[i]) < 1e-4 * f) && fl === 0, 'twenty modes begin with the same ten, and none is taken for a free movement of the whole', s20.rounds + ' ' + fl);
  ok(b1.settled && s1.settled && Math.abs(b1.f[0] - 0.063) < 0.003 && Math.abs(b1.f[3] - 0.217) < 0.006 && Math.abs(s1.f[3] - b1.f[3]) < 0.003, 'on the normal mesh: blades at 0.063 Hz, the tower with its rotor at 0.22 Hz', b1.f.join(' ') + ' | ' + s1.f.join(' '));
}

// ---------- 6. on the page ----------
(async () => {
  const toast = (t) => { const e = t.doc.getElementById('toastS'); return e.hidden ? '' : e.textContent; };
  const parts = (t) => t.doc.getElementById('partsS');
  let t = H.open({ hash: '#turbine' }); await t.wait(10); t.frame();
  ok(t.ex().id === 'turbine' && t.ex().title === 'Wind turbine' && t.ex().opt.tower === 'beam' && t.errors.length === 0, 'the page opens on the turbine from its link, with the tower as beams', t.errors.join('|'));
  t.click('#bSExamples'); await t.wait(10);
  const rows = Array.from(parts(t).querySelectorAll('.part')).map((r) => r.firstChild.textContent + ':' + (r.querySelector('b') ? r.querySelector('b').textContent : Array.from(r.querySelectorAll('button')).map((b) => b.textContent + (b.classList.contains('on') ? '*' : '')).join('/')));
  ok(!parts(t).hidden && rows.join() === 'Blades:Plates,Hub:Solid cells,Shaft:Beam,Nacelle:Mass,Tower:Beam*/Solid cells', 'the sheet lists the parts, each with its kind of element, and the choice for the tower', rows.join());
  ok(/3,456 shell elements/.test(t.text('meshSInfo')) && /17 beams/.test(t.text('meshSInfo')) && /192 solid cells/.test(t.text('meshSInfo')) && /1 mass/.test(t.text('meshSInfo')), 'the mesh line counts plates, beams, solid cells and the mass', t.text('meshSInfo'));
  ok(t.doc.querySelectorAll('#matS [data-mat^="t"]').length === 4 && /Tower wall at the foot/.test(t.doc.getElementById('matS').textContent), 'the wall of the tower can be typed');
  t.click('#modelS [data-xs]');
  t.api().solve(); ok(await until(() => !!t.ui().result && !t.api().busy()), 'it solves on the page');
  let r = t.ui().result; t.frame();
  ok(r.checks.length === 2 && Math.abs(r.checks[0].diff) < 0.01 && Math.abs(r.checks[1].diff) < 0.04 && t.errors.length === 0, 'with its two checks', t.errors.join('|'));
  t.click('#bSDetails'); let body = t.text('detSBody');
  ok(/Movement of the tower top/.test(body) && /Movement of the blade tips against the hub/.test(body) && /Beams and other parts/.test(body) && !/NaN|undefined|Infinity/.test(body), 'Details shows them, and the beams');
  t.click('#detailsS [data-xs]');
  // the tower as solid cells: the model is built again, the result follows, the choice is kept
  t.click('#bSExamples'); await t.wait(10);
  t.click('#partsS [data-po="tower:solid"]');
  ok(t.ex().opt.tower === 'solid' && t.S().opt.turbine.tower === 'solid' && /1,152 solid cells/.test(t.text('meshSInfo')) && /1 beam,/.test(t.text('meshSInfo')), 'a tap on Solid cells builds the tower in cells', t.text('meshSInfo'));
  ok(parts(t).querySelector('.on').textContent === 'Solid cells' && t.doc.querySelectorAll('#matS [data-mat^="t"]').length === 3 && t.cfg().mats.length === 4, 'the button shows it, and the wall of the tower is no longer typed');
  ok(await until(() => !!t.ui().result && !t.api().busy()), 'the result on show is worked out again');
  r = t.ui().result; t.click('#modelS [data-xs]'); t.frame();
  ok(r.checks.length === 2 && Math.abs(r.checks[0].diff) < 0.015 && r.solid6 && t.cfg().sup['Tower foot'] === 'fix' && t.cfg().loads.filter((l) => l.v).length === 3 && t.errors.length === 0, 'with the same supports and loads, and the check of the tower top', t.errors.join('|'));
  t.click('#bSDetails'); body = t.text('detSBody');
  ok(/1,152 solid cells/.test(body) && /Stress in the solid cells \(von Mises\)/.test(body) && !/NaN|undefined|Infinity/.test(body), 'Details counts the cells of hub and tower');
  t.click('#detailsS [data-xs]');
  t.api().level(0); await until(() => !!t.ui().result && !t.api().busy());
  ok(t.ex().opt.tower === 'solid' && t.ex().level === 0 && t.ex().model.solids.conn.length / 8 === 24 + 384, 'another mesh keeps the choice');
  ok(t.api().modes(6) === true && t.ui().mode === 'modes' && Math.abs(t.ui().modes.list[0].f - 0.062) < 0.003 && Math.abs(t.ui().modes.list[3].f - 0.217) < 0.006, 'Modes gives the flapping blades and the tower', toast(t) + ' ' + (t.ui().modes ? t.ui().modes.list.map((q) => q.f.toFixed(3)).join(' ') : ''));
  t.frame(); ok(t.errors.length === 0, 'and draws them', t.errors.join('|'));
  // the choice comes back with the page
  const store = {}; for (let i = 0; i < t.win.localStorage.length; i++) { const k = t.win.localStorage.key(i); store[k] = t.win.localStorage.getItem(k); }
  t.close();
  t = H.open({ hash: '#turbine', storage: store }); await t.wait(10); t.frame();
  ok(t.ex().opt.tower === 'solid' && t.errors.length === 0, 'the page comes back with the tower as it was left', t.errors.join('|'));
  t.click('#bSExamples'); await t.wait(10); t.click('#partsS [data-po="tower:beam"]');
  ok(t.ex().opt.tower === 'beam' && t.ex().model.lines.filter((l) => l.kind === 'beam').length === 9 && toast(t) === '', 'and goes back to beams at a tap, with nothing lost and nothing said');
  // a wall typed for the tower is kept while the tower is cells; a load on the beams has no place on the cells, and the page says so
  t.setInput('#matS [data-mat="t3"]', '80', 'change');
  t.cfg().loads.push({ r: 'Tower', k: 'f', v: 1e3, d: [0, 1, 0] }); t.api().changed(2);
  t.click('#partsS [data-po="tower:solid"]');
  ok(t.cfg().mats[3].t === 0.08 && !t.cfg().loads.some((l) => l.r === 'Tower') && /One load or support was taken off/.test(toast(t)), 'a load on the tower beams is taken off with a word, the typed wall stays', toast(t) + ' ' + t.cfg().mats[3].t);
  t.click('#partsS [data-po="tower:beam"]');
  ok(t.cfg().mats[3].t === 0.08 && /80/.test(t.doc.querySelector('#matS [data-mat="t3"]').value), 'and counts again when the tower is beams');
  t.api().pick('plate'); await t.wait(10);
  ok(parts(t).hidden && parts(t).innerHTML === '', 'an example of one part shows no list of parts');
  t.close();

  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('FAIL the test stopped: ' + (e && e.stack || e)); process.exit(1); });
