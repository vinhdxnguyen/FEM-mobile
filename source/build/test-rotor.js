// Checks the turbine rotor example: three shell blades on a hub of solid cells, carried by the shell model beside its own mesh.
// The model at its three levels, the seams between the root fittings and the hub, its answers, its modes and its place on the page.
'use strict';
const F = require('../src/core3s.js'), X = require('../src/models3s.js'), H = require('./harnessS.js');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
function near(a, b, rel, name) { ok(Math.abs(a - b) <= rel * Math.abs(b) + 1e-12, name, 'got ' + a + ' want ' + b); }
const Q = X.ROTOR, B = X.BLADE, SKID = 30000, STEEL_RHO = 7850;
async function until(f) { for (let i = 0; i < 600; i++) { if (f()) return true; await new Promise((r) => setTimeout(r, 20)); } return false; }

// ---------- 1. the model at the three levels ----------
const cells = [24, 192, 450], tol = [0.09, 0.045, 0.035];
[0, 1, 2].forEach((lv) => {
  const ex = X.build('rotor', lv, { rotor: 'plain' }), m = ex.model, nn = m.X.length / 3, tag = 'level ' + lv + ': ';
  ok(m.kind === 'shell' && F.nSolids(m) === cells[lv] && ex.solidBlocks.length === 3 && ex.solidBlocks.every((b) => b.ne === cells[lv] / 3), tag + 'a shell mesh with ' + cells[lv] + ' solid cells beside it, in three parts', F.nSolids(m));
  // every cell is the right way round and has a volume; together they fill the three-sided block
  let vol = 0, bad = 0; const sc = m.solids.conn;
  for (let e = 0; e < sc.length / 8; e++) {
    const P = []; for (let k = 0; k < 8; k++) P.push([m.X[3 * sc[8 * e + k]], m.X[3 * sc[8 * e + k] + 1], m.X[3 * sc[8 * e + k] + 2]]);
    const a = [P[1][0] - P[0][0], P[1][1] - P[0][1], P[1][2] - P[0][2]], b = [P[3][0] - P[0][0], P[3][1] - P[0][1], P[3][2] - P[0][2]], c = [P[4][0] - P[0][0], P[4][1] - P[0][1], P[4][2] - P[0][2]];
    if (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]) <= 0) bad++;
  }
  ok(bad === 0, tag + 'every cell is right-handed', bad);
  const w = new Float64Array(6 * nn), mass = F.weight(m, [0, 0, -9.81], w), bare = Object.assign({}, m, { solids: null, lines: [] }), w0 = new Float64Array(6 * nn), shellMass = F.weight(bare, [0, 0, -9.81], w0);
  near(mass - shellMass, STEEL_RHO * 3 * Math.sqrt(3) * Q.Rh * Q.Rh * Q.D, 1e-9, tag + 'the hub weighs what a three-sided block of steel weighs');
  // the seams: the rim of every fitting lies on nodes of the hub and is tied to the cells beside it
  const solidNode = new Uint8Array(nn); for (const n of sc) solidNode[n] = 1;
  ok(ex.seams.length > 0 && ex.seams.every((j) => solidNode[j.centre] === 1 && j.lines.length >= 1 && j.lines.every((l) => m.lines[l].kind === 'link' && solidNode[m.lines[l].b] === 1)), tag + 'every node of a fitting\'s rim is a node of the hub, tied to a cell node beside it');
  ok(m.lines.length === ex.seams.reduce((s, j) => s + j.lines.length, 0) && m.lines.every((l) => !F.lineFault(m, l)), tag + 'and the links are sound', m.lines.length);
  const back = ex.byName['Hub back'], onBack = back.nodes.every((n) => Math.abs(m.X[3 * n + 1] + Q.D / 2) < 1e-9 && solidNode[n] === 1);
  ok(onBack && back.nodes.length > back.segs.length / 2 && ex.regions.length === 7, tag + 'the whole back of the hub can be held, three tips and three blades loaded', back.nodes.length + ' ' + ex.regions.length);

  // ---------- 2. its answers ----------
  const cfg = X.defaults(ex), r = X.run(ex, cfg);
  ok(r.ok && r.residual < 1e-8, tag + 'solves', r.msg || r.residual);
  if (!r.ok) return;
  ok(r.checks.length === 1 && r.checks[0].diff > 0 && r.checks[0].diff < tol[lv], tag + 'the tips move a little more than a blade on a root that does not give, within ' + tol[lv] * 100 + ' %', (r.checks[0].diff * 100).toFixed(2) + ' %');
  ok([0, 1, 2].every((d) => Math.abs(r.load[d] + r.react[d]) < 2e-8 * r.gross) && Math.abs(r.load[1] - 6000) < 1e-6, tag + 'the back of the hub carries the 6 kN of the three tips');
  const tips = [1, 2, 3].map((k) => { const ns = ex.byName['Tip ' + k].nodes; let s = 0; ns.forEach((n) => { s += r.U[6 * n + 1]; }); return s / ns.length; });
  ok(Math.abs(tips[0] - tips[1]) < 2e-3 * tips[0] && Math.abs(tips[0] - tips[2]) < 2e-3 * tips[0], tag + 'the three blades move alike', tips.join(' '));
  // the hub: stresses at every node of a cell, none elsewhere, and far below the blades'
  let withS = 0, top = 0; for (let n = 0; n < nn; n++) if (r.solid6[6 * n] === r.solid6[6 * n]) { withS++; top = Math.max(top, F.vonMises3(r.solid6.subarray(6 * n, 6 * n + 6))); }
  ok(withS === solidNode.reduce((s, v) => s + v, 0) && top > 0 && top < 0.5 * r.maxVm, tag + 'the hub has its stresses at its nodes, well below the blades\'', (top / 1e6).toFixed(2) + ' MPa of ' + (r.maxVm / 1e6).toFixed(1));
  let turned = 0; const tn = F.turning(m); for (let n = 0; n < nn; n++) if (solidNode[n] && !tn[n]) for (let k = 3; k < 6; k++) turned += Math.abs(r.U[6 * n + k]);
  ok(turned === 0, tag + 'a node inside the hub does not turn');
  // one tip pushed alone: the other two hardly move, since the hub is stiff
  const c1 = X.defaults(ex); c1.loads.forEach((l) => { if (l.r === 'Tip 2' || l.r === 'Tip 3') l.v = 0; });
  const r1 = X.run(ex, c1), t1 = [1, 2, 3].map((k) => { const ns = ex.byName['Tip ' + k].nodes; let s = 0; ns.forEach((n) => { s += r1.U[6 * n + 1]; }); return s / ns.length; });
  ok(r1.ok && Math.abs(t1[0] - tips[0]) < 0.01 * tips[0] && Math.abs(t1[1]) < 0.01 * t1[0] && Math.abs(t1[2]) < 0.01 * t1[0] && r1.checks.length === 0, tag + 'one tip pushed alone leaves the other blades nearly still', t1.join(' '));
  // own weight
  const cg = X.defaults(ex); cg.loads.forEach((l) => { l.v = 0; }); cg.g = 1; const rg = X.run(ex, cg);
  ok(rg.ok && Math.abs(Math.abs(rg.react[2]) - mass * 9.81) < 1e-6 * mass * 9.81, tag + 'under own weight the hub carries the weight of the rotor', rg.ok ? rg.react[2] : rg.msg);

  // ---------- 3. vibration modes ----------
  const md = X.runModes(ex, cfg, 6);
  ok(md.ok && md.modes.length >= 6, tag + 'the modes run', md.msg);
  if (md.ok) {
    const f = md.modes.filter((q) => !q.rigid).map((q) => q.f);
    ok(Math.abs(f[1] - f[0]) < 0.01 * f[0] && Math.abs(f[2] - f[0]) < 0.01 * f[0] && f[3] > 2 * f[0], tag + 'the first three modes are the three blades flapping at one frequency', f.slice(0, 4).join(' '));
    const one = X.build('blade', lv, { blade: 'plain' }), mo = X.runModes(one, X.defaults(one), 2);
    ok(mo.ok && f[0] < mo.modes[0].f && f[0] > 0.93 * mo.modes[0].f, tag + 'a little below the single blade built in at its root', f[0] + ' against ' + (mo.ok && mo.modes[0].f));
    near(md.mass, mass, 1e-9, tag + 'the mass is that of blades, fittings and hub');
  }
});

// ---------- 4. on the page ----------
(async () => {
  const toast = (t) => { const e = t.doc.getElementById('toastS'); return e.hidden ? '' : e.textContent; };
  let t = H.open({ hash: '#rotor', storage: { 'femmobile3s.v1': JSON.stringify({ v: 1, ov: 3, opt: { rotor: { rotor: 'plain' } } }) } }); await t.wait(10); t.frame();
  ok(t.ex().id === 'rotor' && t.ex().title === 'Turbine rotor' && t.errors.length === 0, 'the page opens on the rotor from its link', t.errors.join('|'));
  const count = () => { const b = t.api().buffers(); let s = 0; for (let i = 0; i < b.idb.length; i++) if (b.idb[i] === SKID) s++; return s; };
  const far = count(); t.cam().s *= 6; t.frame(); const close = count();
  ok(far > 200 && close > 10 * far, 'the hub shows in the picture, and larger from close by', far + ' ' + close);
  t.click('#bSParams'); await t.wait(10);
  ok(/192 solid cells/.test(t.text('meshSInfo')) && /stiff links/.test(t.text('meshSInfo')), 'the mesh line counts the solid cells and the links', t.text('meshSInfo'));
  t.click('#modelS [data-xs]');
  t.api().solve(); ok(await until(() => !!t.ui().result && !t.api().busy()), 'it solves on the page');
  const r = t.ui().result; t.frame();
  ok(r.solid6 && r.checks.length === 1 && Math.abs(r.checks[0].diff) < 0.045 && t.errors.length === 0, 'with its check and the stresses of the hub', t.errors.join('|'));
  t.click('#bSDetails'); const body = t.text('detSBody');
  ok(/Solid cells and links/.test(body) && /Stress in the solid cells \(von Mises\)/.test(body) && /worked out together with the plates/.test(body) && !/Beams and other parts/.test(body) && !/NaN|undefined|Infinity/.test(body), 'Details tells of the solid cells', body.slice(body.indexOf('Solid cells and'), body.indexOf('Solid cells and') + 200));
  ok(/192 solid cells/.test(body), 'and the calculation counts them');
  t.click('#detailsS [data-xs]');
  // every result colours the hub: its faces take the colours of the scale
  const tint = () => { const im = t.api().buffers(); let h = 0; for (let i = 0; i < im.idb.length; i++) if (im.idb[i] === SKID) h = (h * 31 + im.img.data[4 * i] + 7 * im.img.data[4 * i + 1] + 13 * im.img.data[4 * i + 2]) | 0; return h; };
  const seen = new Set();
  for (const id of ['vm', 'u', 'xx', 'yy', 'p1', 'p3']) { t.setInput('#resSField', id, 'change'); t.frame(); seen.add(tint()); }
  ok(seen.size >= 5 && t.errors.length === 0, 'the hub takes its own colours for each result', seen.size + ' ' + t.errors.join('|'));
  // a tap on a node of the hub reads its stress
  { const sc = t.ex().model.solids.conn; let n = -1; t.setInput('#resSField', 'vm', 'change'); t.frame();
    const b = t.api().pin().box, clear = (p) => b.every((q) => p[0] < q[0] || p[0] > q[2] || p[1] < q[1] || p[1] > q[3]);   // the pin has a tap of its own
    for (const c of sc) if (t.api().visible(c) && t.ui().nodeVm[c] > 0 && clear(t.api().screen(c))) { n = c; break; }
    if (n >= 0) { const p = t.api().screen(n); t.tapScreen(p[0], p[1]); t.frame(); }
    ok(n >= 0 && t.ui().probe >= 0, 'a tapped node of the hub can be read', n); }
  ok(t.api().modes(6) === true && t.ui().mode === 'modes' && Math.abs(t.ui().modes.list[0].f - 0.899) < 0.01, 'Modes gives the flapping blades at 0.90 Hz', toast(t));
  t.frame(); ok(t.errors.length === 0, 'and draws them', t.errors.join('|'));
  t.close();

  t = H.open({ hash: '#rotor', storage: { 'femmobile3s.v1': JSON.stringify({ v: 1, ov: 3, opt: { rotor: { rotor: 'plain' } } }) } }); await t.wait(10); t.frame();
  t.click('#bSHeat'); await t.wait(10);
  ok(t.ui().mode !== 'heat' && /cannot take part in this kind of run yet/.test(toast(t)), 'Heat says that this model cannot take part yet', toast(t));
  t.api().solve(); await until(() => !!t.ui().result && !t.api().busy()); t.frame();
  ok(t.doc.getElementById('bSTime').hidden, 'and In time is not offered');
  t.close();

  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('FAIL the test stopped: ' + (e && e.stack || e)); process.exit(1); });
