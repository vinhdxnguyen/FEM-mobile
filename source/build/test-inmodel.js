// Checks the 3D floater w/ internal (inmodel3s.js): the floater with every plate, stiffener and frame of its inside, on the water and
// mooring springs of the other floaters, with its ballast. Its place in the list, its parts, the balance of a body on springs, its
// own weight afloat, its slow modes, its draft, what Parameters changes, its signs and stiffeners on the picture, and the page.
// Fine (130,000 unknowns) is built and counted; it is solved only with FINE=1.
'use strict';
const F = require('../src/core3s.js'), X = require('../src/models3s.js'), B3 = require('../src/core3d.js'), I = require('../src/inside3s.js'), H = require('./harnessS.js');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
function near(a, b, rel, name) { ok(Math.abs(a - b) <= rel * Math.abs(b) + 1e-12, name, 'got ' + a + ' want ' + b); }
async function until(f) { for (let i = 0; i < 6000; i++) { if (f()) return true; await new Promise((r) => setTimeout(r, 20)); } return false; }
const RHOW = 1025, MOOR = 25e3, STEEL = I.steel(I.build().features).total, UNKNOWNS = [29430, 37044, 129942];
const massOf = (m) => { const wv = new Float64Array(m.X.length * 2); F.weight(m, [0, 0, -1], wv); let s = 0; for (let i = 2; i < wv.length; i += 6) s -= wv[i]; return s; };

// ---------- 1. its place in the list ----------
{
  const L = X.LIST, it = L.filter((x) => x.id === 'inside')[0];
  ok(it && it.title === '3D floater w/ internal' && it.kind === 'shell' && it.opts.map((o) => o.key).join() === 'design,load,walls' && it.opts[2].choices.map((c) => c.join(':')).join() === 'plates:Shells,cells:Cells', 'the floater with its inside is in the list, a shell example whose plates can be cells');
  ok(it && it.parts.map((q) => q.join(':')).join() === 'Stiffeners and face plates:Beams, set off,Struts:Beam,Ballast:Mass,Water and mooring:Springs', 'its parts are named', it && it.parts.join());
}

// ---------- 2. the model at Coarse and Normal ----------
const slow = {};
[0, 1, 2].forEach((lv) => {
  const ex = X.build('inside', lv), cfg = X.defaults(ex), m = ex.model, tag = ['Coarse', 'Normal', 'Fine'][lv] + ': ', nn = m.X.length / 3;
  ok(6 * nn === UNKNOWNS[lv] && ex.level === lv, tag + 'as many unknowns as its mesh has', 6 * nn);
  ok(cfg.mats.length === 3 && cfg.mats.map((q) => q.name + ' ' + q.t * 1000).join() === 'Column plates and bulkheads 32,Pontoon plates 28,Ring and web frames 20' && cfg.mats.every((q) => q.rho0 === 7850 && !q.fixed),
    tag + 'three plate thicknesses to type, each keeping steel\'s own density', JSON.stringify(cfg.mats.map((q) => q.name)));
  ok(ex.blocks.length === 41 && ex.blocks.every((b, i) => b.free && b.e0 === (i ? ex.blocks[i - 1].e0 + ex.blocks[i - 1].ne : 0) && b.nodes.length === 4 * b.ne) && ex.blocks[ex.blocks.length - 1].e0 + ex.blocks[ex.blocks.length - 1].ne === m.conn.length / 4,
    tag + 'its 41 parts are blocks that run on from one another, each a free one with its nodes four to an element');
  ok(ex.regions.length === 7 && ex.regions.filter((r) => r.sup.length === 1).length === 4 && ex.regions.every((r) => r.loads.join() === 'f' && r.elems.length > 0) && Object.keys(cfg.sup).length === 0,
    tag + 'seven places to load, the four columns can be held, and nothing is held fast');
  // the steel and the ballast
  const sp = m.points.filter((p) => p.k), bal = m.points.filter((p) => p.m), mass = massOf(m);
  near(mass, RHOW * B3.hullVolume(20), 1e-9, tag + 'with its ballast it weighs what the hull pushes away at 20 m draft');
  near(ex.ballast, RHOW * B3.hullVolume(20) - STEEL, 1e-9, tag + 'its ballast is that less the drawing\'s steel: the plates and beams carry exactly that');
  const bottom = new Set(); ex.blocks.filter((b) => /^pontoon\d\.shell_bottom$/.test(b.tag)).forEach((b) => b.nodes.forEach((n) => bottom.add(n)));
  ok(bal.length === bottom.size && bal.every((p) => bottom.has(p.n) && p.inside), tag + 'the ballast rests on the pontoons\' bottoms, a share on every node there', bal.length + ' of ' + bottom.size);
  // the springs: four water springs half way up the pontoons on the column walls, three moorings at the fairleads
  const water = sp.filter((p) => p.k[2] > 0), moor = sp.filter((p) => p.k[0] > 0), C = [[0, 0]].concat(I.HULL.ang.map((a) => [51.75 * Math.cos(a * Math.PI / 180), 51.75 * Math.sin(a * Math.PI / 180)]));
  const colOf = (n) => { let b = 0, d = Infinity; C.forEach((c, i) => { const q = Math.hypot(m.X[3 * n] - c[0], m.X[3 * n + 1] - c[1]); if (q < d) { d = q; b = i; } }); return b; };
  const kz = [0, 0, 0, 0], zk = [0, 0, 0, 0];
  water.forEach((p) => { const c = colOf(p.n); kz[c] += p.k[2]; zk[c] += p.k[2] * m.X[3 * p.n + 2]; });
  ok(kz.every((k, c) => Math.abs(k / B3.waterSpring(c, RHOW) - 1) < 1e-12 && Math.abs(zk[c] / k + 16.5) < 1e-9), tag + 'each column\'s water spring is its waterline area times the weight of sea water, centred half way up the pontoons', kz.map((k) => k.toExponential(4)).join(' '));
  ok(water.every((p) => p.k[0] === 0 && p.k[1] === 0 && Math.abs(Math.hypot(m.X[3 * p.n] - C[colOf(p.n)][0], m.X[3 * p.n + 1] - C[colOf(p.n)][1]) - (colOf(p.n) ? 6.25 : 5)) < 1e-6), tag + 'it is shared by the nodes of the column\'s wall, upward only');
  const sw = water.filter((p) => p.sign === 'water');
  ok(sw.length === 4 && sw.every((p, c) => p.at[0] === C[c][0] && p.at[1] === C[c][1] && p.at[2] === -16.5) && sp.every((p) => p.inside), tag + 'one water sign on each column\'s axis half way up the pontoons, and no spring drawn as a leg');
  const sm = moor.filter((p) => p.sign === 'moor'), mk = moor.reduce((s, p) => s + p.k[0], 0);
  ok(sm.length === 3 && Math.abs(mk - 3 * MOOR) < 1e-6 && moor.every((p) => p.k[1] === p.k[0] && p.k[2] === 0) && sm.every((p, i) => { const r = Math.hypot(p.at[0], p.at[1]); return Math.abs(r - 58) < 1e-9 && p.at[2] === -14 && Math.abs(p.out[0] - p.at[0] / r) < 1e-12 && Math.abs(p.out[1] - p.at[1] / r) < 1e-12; }),
    tag + 'three moorings of 25 kN/m sideways, each sign at its fairlead on the wall, pointing away from the centre', mk);
  const S = F.partSkin(m, 1), shown = m.lines.filter((l) => l.kind === 'beam').length, nT = m.lines.filter((l) => l.sec && l.sec.name === 'stiff_T').length, nF = m.lines.filter((l) => l.sec && l.sec.name === 'face_plate').length;
  ok(m.lines.filter((l) => l.kind === 'link').every((l) => l.inside) && m.lines.filter((l) => l.kind === 'link').length === 24, tag + 'the struts\' ends are tied by four hidden links each');
  ok(S.quad.length / 4 >= 2 * nT + nF + (shown - nT - nF) * 8 && S.kind.every((k) => k !== 4), tag + 'every stiffener is drawn as its web and flange, a face plate as its bar, a strut as its tube', S.quad.length / 4 + ' strips for ' + shown + ' beams');
  {   // where the side stiffeners of two pontoons end at the hub's corners, their drawn ends meet; no drawn bar runs on far
    const pts = {}; for (let q = 0; q < S.ql.length; q++) { const li = S.ql[q]; if (li < 0) continue; for (let k = 0; k < 4; k++) { const v = S.quad[4 * q + k]; (pts[li + ':' + S.end[v]] = pts[li + ':' + S.end[v]] || new Set()).add(v); } }
    const rc = 6.25 / Math.sin(Math.PI / 3), at = {}; let pairs = 0, worst = 0;
    m.lines.forEach((l, i) => { if (!/long_stiff_side/.test(l.role)) return; [[l.a, 0], [l.b, 1]].forEach(([n, e]) => { if (Math.abs(Math.hypot(m.X[3 * n], m.X[3 * n + 1]) - rc) < 1e-6) (at[n] = at[n] || []).push(i + ':' + e); }); });
    Object.values(at).forEach((E) => { if (E.length !== 2) return; pairs++; const [pa, pb] = E.map((k) => [...pts[k]]);
      pa.forEach((a) => { let best = Infinity; pb.forEach((b) => { if (Math.abs(S.wz[a] - S.wz[b]) < 1e-9 && Math.abs(S.wy[a]) === Math.abs(S.wy[b])) best = Math.min(best, Math.hypot(S.V[3 * a] - S.V[3 * b], S.V[3 * a + 1] - S.V[3 * b + 1], S.V[3 * a + 2] - S.V[3 * b + 2])); }); worst = Math.max(worst, best); }); });
    ok(pairs === [6, 9, 24][lv] && worst < 1e-6, tag + 'the side stiffeners of two pontoons meet in a mitre at each corner of the hub, drawn with no gap', pairs + ' pairs, ' + worst);
    const runOn = m.lines.filter((l) => l.draw).map((l) => [].concat(l.draw.ma || [], l.draw.mb || [], l.draw.na || [], l.draw.nb || []).length).reduce((a, b) => a + b, 0);
    ok(runOn > 0 && m.lines.filter((l) => l.kind === 'beam').every((l) => !l.draw || ['a', 'b', 'va', 'vb'].every((k) => !(k in l.draw))), tag + 'bars are drawn on to where they meet, by planes alone', runOn);
  }
  if (lv === 2 && !process.env.FINE) return;
  // the push on the centre column: the balance of a body on springs
  const r = X.run(ex, cfg);
  ok(r.ok && r.checks.length === 2 && r.residual < 1e-5, tag + 'it solves on its springs and shows two checks', r.ok ? r.residual : r.error);
  if (!r.ok) return;
  ok(Math.abs(r.checks[0].diff) < 1e-4 && Math.abs(r.checks[0].ref - 0.4) < 1e-12, tag + 'the mooring takes the push: 400 mm of drift', r.checks[0].diff);
  ok(Math.abs(r.checks[1].diff) < 1e-3 && r.checks[1].fe > 0, tag + 'the two outer columns beside the push take its moment on their water springs', r.checks[1].diff);
  ok([0, 1, 2].every((d) => Math.abs(r.load[d] + r.react[d]) < 1e-4 * r.gross), tag + 'the springs carry the load');
  // a column held: the checks of a floating body step aside, and a push down on another column gives as its steel says
  const ch = X.defaults(ex); ch.sup['Centre column'] = 'fix'; ch.loads = [{ r: 'Outer column 1', k: 'f', v: 1e6, d: [0, 0, -1] }];
  const rh = X.run(ex, ch);
  ok(rh.ok && rh.checks.length === 0, tag + 'with the centre column held it solves, with no check of a floating body', rh.error);
  if (lv === 0) {
    const ring = ex.regions.filter((q) => q.name === 'Outer column 1')[0].nodes, drop = (U) => ring.reduce((s, n) => s - U[6 * n + 2], 0) / ring.length;
    const c3 = X.defaults(ex); c3.sup = ch.sup; c3.loads = ch.loads; c3.mats.forEach((q) => { q.E /= 2; }); const r3 = X.run(ex, c3);
    ok(r3.ok && drop(r3.U) > 1.8 * drop(rh.U), tag + 'half the stiffness of its steel, plates and beams alike, near twice the give', r3.ok ? drop(r3.U) / drop(rh.U) : r3.error);
    ex.sync(X.defaults(ex));
  }
  // its own weight afloat: the push of the water holds it, under the columns into their walls at the keel, the rest on the pontoons' bottoms
  const c2 = X.defaults(ex); c2.g = 1; c2.loads.forEach((l) => { l.v = 0; }); const r2 = X.run(ex, c2);
  let uz = 0; if (r2.ok) for (let i = 0; i < nn; i++) uz = Math.max(uz, Math.abs(r2.U[6 * i + 2]));
  ok(r2.ok && Math.abs(r2.load[2]) < 1e-6 * r2.gross && uz < 0.15 && r2.maxVm < 200e6, tag + 'under its own weight the push of the water balances it, and nothing moves far or is stressed near yield', r2.ok ? uz.toFixed(3) + ' m, ' + (r2.maxVm / 1e6).toFixed(0) + ' MPa' : r2.error);
  const hub = 6.25 / Math.sin(Math.PI / 3), pk = r2.ok ? [m.X[3 * r2.maxVmAt], m.X[3 * r2.maxVmAt + 1]] : [0, 0];
  ok(r2.ok && r2.maxVmSharp === (Math.abs(Math.hypot(pk[0], pk[1]) - hub) < 2), tag + 'its largest stress sits by a corner where two pontoons meet, and is named as at a sharp corner', r2.ok ? pk.map((v) => v.toFixed(2)).join(', ') + ' ' + r2.maxVmSharp : '');
  if (lv === 2) return;
  // the slow modes of a body on springs, then the hull's own
  const md = X.runModes(ex, cfg, 10);
  ok(md.ok && md.modes.every((z) => !z.rigid), tag + 'ten modes, none taken for a free movement', md.ok ? '' : md.error);
  if (!md.ok) return;
  let kzz = 0; sp.forEach((p) => { kzz += p.k[2]; });
  near(md.modes[0].f, Math.sqrt(3 * MOOR / mass) / (2 * Math.PI), 0.01, tag + 'the slowest is the drift on the mooring');
  ok(md.modes.some((z) => Math.abs(z.f - Math.sqrt(kzz / mass) / (2 * Math.PI)) < 0.01 * z.f), tag + 'the bob up and down on the water springs is among them');
  ok(md.modes[6].f > 1 && md.modes[6].f < 1.5 && Math.abs(md.modes[6].f / md.modes[7].f - 1) < 1e-3, tag + 'after the six slow ones the hull bends, a pair near 1.2 to 1.3 Hz with its ballast', md.modes[6].f);
  slow[lv] = md.modes.map((z) => z.f);
});
ok(slow[0] && slow[1] && slow[1].slice(0, 6).every((f, i) => Math.abs(f / slow[0][i] - 1) < 0.01), 'the slow modes of a body on springs are the same on both meshes');

// ---------- 3. what Parameters changes, and the draft ----------
{
  const ex = X.build('inside', 0), m = ex.model, c = X.defaults(ex), base = massOf(m), steelOf = () => massOf(m) - ex.ballast;
  // the density typed: every plate and beam keeps its share, so the whole steel scales
  c.mats.forEach((q) => { const f = q.rho / q.rho0; q.rho0 = 8000; q.rho = 8000 * f; });
  m.mat = c.mats; ex.sync(c);
  const ballastNow = () => m.points.reduce((t, p) => t + (p.m || 0), 0);
  near(massOf(m) - ballastNow(), STEEL * 8000 / 7850, 1e-9, 'a density of 8,000 typed for the steel: the plates and beams weigh that much more, each keeping its share');
  near(massOf(m), base, 1e-12, 'and the ballast is that much less, so the whole still weighs what the hull pushes away');
  const back = X.defaults(ex); m.mat = back.mats; ex.sync(back);
  near(massOf(m), base, 1e-12, 'and back');
  // a thicker plate moves the stiffeners on it off by half the change
  const st = m.lines.filter((l) => l.pk === 0), before = st.map((l) => Math.hypot(...l.off));
  const ct = X.defaults(ex); ct.mats[0].t = 0.040; m.mat = ct.mats; ex.sync(ct);
  ok(st.length > 0 && st.every((l, i) => Math.abs(Math.hypot(...l.off) - before[i] - 0.004) < 1e-12) && m.lines.every((l) => !F.lineFault(m, l)), 'a column plate typed at 40 mm sets its stiffeners 4 mm further off it', st.length);
  m.mat = back.mats; ex.sync(back);
  // the ballast follows the steel typed, so it floats at its draft whatever its plates
  for (const [what, set] of [['column plates of 40 mm', (q) => { q.mats[0].t = 0.040; }], ['a density of 8,000', (q) => { q.mats.forEach((p) => { p.rho *= 8000 / p.rho0; p.rho0 = 8000; }); }]]) {
    const cw = X.defaults(ex); set(cw); cw.g = 1; cw.loads.forEach((l) => { l.v = 0; }); const r = X.run(ex, cw);
    ok(r.ok && Math.abs(r.load[2]) < 1e-6 * r.gross && Math.abs(massOf(m) - RHOW * B3.hullVolume(20)) < 1e-6 * RHOW * B3.hullVolume(20), 'with ' + what + ' the ballast follows, and it still floats at 20 m', r.ok ? r.load[2] : r.error);
  }
  m.mat = back.mats; ex.sync(back);
  // the draft
  const V = (d) => B3.hullVolume(d);
  ok(X.defaults(ex).draft === 20 && ex.water && ex.water.range.join() === '7.5,34.5', 'it starts at its drawn draft of 20 m, kept between the decks');
  near(ex.water.ballastAt(30) - ex.water.ballastAt(20), RHOW * (V(30) - V(20)), 1e-9, 'ten metres deeper takes that much more water as ballast');
  for (const d of [12, 30]) {
    const cd = X.defaults(ex); cd.draft = d; cd.g = 1; cd.loads.forEach((l) => { l.v = 0; }); const r = X.run(ex, cd);
    ok(r.ok && Math.abs(r.load[2]) < 1e-6 * r.gross && Math.abs(massOf(m) - RHOW * V(d)) < 1e-6 * RHOW * V(d), 'at ' + d + ' m its weight and the push of the water balance', r.ok ? r.load[2] : r.error);
  }
  ex.sync(X.defaults(ex));
}

// ---------- 4. on the page ----------
(async () => {
  const toast = (t) => { const e = t.doc.getElementById('toastS'); return e.hidden ? '' : e.textContent; };
  let t = H.open({ hash: '#inside' }); await t.wait(10); t.frame();
  ok(t.ex().id === 'inside' && t.ex().title === '3D floater w/ internal' && t.ex().level === 1 && t.errors.length === 0, 'the page opens on the floater with its inside from its link, on the Normal mesh', t.errors.join('|'));
  t.api().level(0); await t.wait(10);
  ok(t.doc.getElementById('bSReset').disabled, 'on another mesh, with nothing changed, there is nothing to put back');
  t.click('#bSParams'); await t.wait(10);
  const rows = Array.from(t.doc.getElementById('partsS').querySelectorAll('.part')).map((r) => r.firstChild.textContent + ':' + (r.querySelector('b') || r.querySelector('.on')).textContent);
  ok(rows.join() === 'Stiffeners and face plates:Beams, set off,Struts:Beam,Ballast:Mass,Water and mooring:Springs,Inside:As drawn,Load:Push or own weight,Plates:Shells', 'Parameters names its parts', rows.join());
  const mat = t.text('matS');
  ok(/Column plates and bulkheads thickness/.test(mat) && /Pontoon plates thickness/.test(mat) && /Ring and web frames thickness/.test(mat) && t.doc.querySelector('[data-mat="rho"]').value === '7850', 'the three thicknesses can be typed, and the density shows steel\'s own', mat.slice(0, 200));
  ok(/shell elements/.test(t.text('meshSInfo')) && /beams/.test(t.text('meshSInfo')), 'the mesh line counts its plates and beams', t.text('meshSInfo'));
  t.click('#modelS [data-xs]');
  t.api().solve(); ok(await until(() => !!t.ui().result && !t.api().busy()), 'it solves on the page', toast(t));
  const r = t.ui().result; t.frame();
  ok(r && r.checks.length === 2 && Math.abs(r.checks[0].diff) < 1e-3 && Math.abs(r.checks[1].diff) < 1e-3 && t.errors.length === 0, 'drift and tilt are the balance of a body on springs, and it draws', t.errors.join('|'));
  t.click('#bSDetails'); const body = t.text('detSBody');
  ok(/Drift of the floater along the push/.test(body) && /Largest stress \(von Mises\)/.test(body) && /two faces of the plate/.test(body) && !/NaN|undefined|Infinity/.test(body), 'Details shows the checks and the largest stress, with no broken number', body.slice(0, 200));
  t.click('#detailsS [data-xs]');
  // the stress components on parts whose elements lie in no grid
  ['xx', 'zz', 'p1'].forEach((id) => { const f = r.field.get(id, 1); ok(f && isFinite(f.hi) && isFinite(f.lo) && f.v.length === 4 * t.ex().model.conn.length / 4 && f.v.every((x) => x === x), 'the stress ' + id + ' is read on every corner of every element'); });
  t.tapScreen(195, 300); t.frame(); ok(t.errors.length === 0, 'a tap on the picture is taken without an error', t.errors.join('|'));
  ok(t.api().modes(10) === true && t.ui().mode === 'modes' && t.ui().modes.list.length === 10 && t.ui().modes.nRigid === 0 && Math.abs(t.ui().modes.list[0].f - 0.0096) < 0.0004, 'Modes shows ten, the slow drift on the mooring first', toast(t));
  t.frame(); ok(t.errors.length === 0, 'and draws them', t.errors.join('|'));
  // the density typed in Parameters keeps each plate's share
  t.click('#bSParams'); await t.wait(10);
  const inp = t.doc.querySelector('[data-mat="rho"]'); inp.value = '8000'; inp.dispatchEvent(new t.win.Event('change', { bubbles: true })); await t.wait(5);
  t.click('#modelS [data-xs]');
  t.cfg().sup['Outer column 1'] = 'fix'; t.api().solve(); ok(await until(() => !!t.ui().result && !t.api().busy()), 'with an outer column held it solves', toast(t));
  ok(t.ui().result && t.ui().result.checks.length === 0, 'and the checks of a floating body step aside');
  const shareOk = () => t.cfg().mats.every((q, j) => q.rho0 === 8000 && Math.abs(q.rho / 8000 - t.ex().mats[j].rho / 7850) < 1e-12);
  ok(t.ex().level === 0 && shareOk(), 'a density typed sets steel\'s own, and each plate takes the share this mesh needs of it', JSON.stringify(t.cfg().mats.map((q) => [q.rho0, q.rho])));
  t.api().level(1); ok(await until(() => !!t.ui().result && !t.api().busy()) && t.ex().level === 1 && shareOk(), 'on another mesh the typed density stays, with that mesh\'s shares', JSON.stringify(t.cfg().mats.map((q) => [q.rho0, q.rho])));
  t.close();
  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('FAIL the test stopped: ' + (e && e.stack || e)); process.exit(1); });
