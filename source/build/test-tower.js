// Checks the tower example: a tube meshed in shells below, carried on as a beam above through a joint, with a mass on top.
// The mesh at its three levels, its answers against beam theory, the surface the beams are drawn with, and its place on the page.
'use strict';
const F = require('../src/core3s.js'), X = require('../src/models3s.js'), B3 = require('../src/core3d.js'), H = require('./harnessS.js');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
function near(a, b, rel, name) { ok(Math.abs(a - b) <= rel * Math.abs(b) + 1e-12, name, 'got ' + a + ' want ' + b); }
const T = X.TOWER, SKID = 30000;
async function until(f) { for (let i = 0; i < 400; i++) { if (f()) return true; await new Promise((r) => setTimeout(r, 20)); } return false; }

// ---------- 1. the model at the three levels ----------
const want = [[16, 8, 4], [24, 14, 8], [32, 20, 12]];
[0, 1, 2].forEach((lv) => {
  const ex = X.build('tower', lv, { tower: 'plain' }), m = ex.model, [nc, nz, nb] = want[lv], nn = m.X.length / 3, ne = m.conn.length / 4, tag = 'level ' + lv + ': ';
  ok(ne === nc * nz && nn === nc * (nz + 1) + 1 + nb, tag + nc + ' by ' + nz + ' shell elements, and a node for the joint and each beam', nn + ' ' + ne);
  const kinds = {}; m.lines.forEach((l) => { kinds[l.kind] = (kinds[l.kind] || 0) + 1; });
  ok(kinds.beam === nb && kinds.link === nc && m.lines.length === nb + nc, tag + nb + ' beams and a joint of ' + nc + ' links', JSON.stringify(kinds));
  ok(m.points.length === 1 && m.points[0].m === T.mass && m.points[0].n === ex.top && Math.abs(m.X[3 * ex.top + 2] - T.H) < 1e-12, tag + 'the mass sits on the top node');
  ok(Math.abs(m.X[3 * ex.foot + 2] - T.split) < 1e-12 && Math.hypot(m.X[3 * ex.foot], m.X[3 * ex.foot + 1]) < 1e-12 && ex.joint.centre === ex.foot, tag + 'the beam starts on the axis, where the mesh ends');
  let top = 0; for (let i = 0; i < nn; i++) if (i !== ex.foot && Math.abs(m.X[3 * i + 2] - T.split) < 1e-9) top++;
  ok(top === nc && ex.joint.lines.length === nc, tag + 'every node of the top ring is tied to it');
  ok(ex.regions.map((r) => r.name).join() === 'Base,Lower wall,Upper tube' && ex.byName['Upper tube'].line === true, tag + 'a base to hold, a wall and a tube to load');
  ok(ex.mats.length === 2 && m.lines.every((l) => !F.lineFault(m, l)) && m.points.every((q) => !F.pointFault(m, q)), tag + 'the parts are sound');

  // ---------- 2. its answers ----------
  const cfg = X.defaults(ex), r = X.run(ex, cfg);
  ok(r.ok && r.residual < 1e-7, tag + 'solves', r.msg || r.residual);   // the stiff links of the joint cost a digit of the residual
  if (!r.ok) return;
  const tol = [[0.02, 0.01, 0.005], [1e-6, 1e-6, 1e-6], [0.01, 0.005, 0.003]];
  ok(r.checks.length === 3, tag + 'three checks');
  r.checks.forEach((c, i) => ok(Math.abs(c.diff) < tol[i][lv], tag + c.label + ' within ' + tol[i][lv] * 100 + ' %', (c.diff * 100).toFixed(3) + ' %'));
  const sec = B3.tube(T.D, T.t), E = cfg.mats[0].E, L = T.H, d = T.push * L * L * L / (3 * E * sec.Iy);
  ok(r.checks[0].fe > d && r.checks[0].fe < 1.03 * d, tag + 'the top moves a little more than the slender-beam value, by the shear', r.checks[0].fe / d);
  near(r.checks[1].fe, T.push * (T.H - T.split), 1e-6, tag + 'the joint passes on force times the height above it');
  ok(r.parts && r.parts.lines.length === m.lines.length && r.parts.points.length === 1 && r.parts.joint, tag + 'the forces in the parts come with the answer');
  near(Math.hypot(r.parts.joint.f[0], r.parts.joint.f[1], r.parts.joint.f[2]), T.push, 1e-6, tag + 'and the whole push goes through the joint');
  ok([0, 1, 2].every((k) => Math.abs(r.load[k] + r.react[k]) < 1e-6 * r.gross), tag + 'the base carries the load');

  // the beam's wall: bending stress M c / I at the foot of the beam
  const sk = F.partSkin(m, 0.1), ss = F.skinStress(m, sk, r.U, 'vm'), want1 = T.push * (T.H - T.split) * (T.D / 2) / sec.Iy;
  near(ss.top, want1, 0.02, tag + 'the largest stress of the beam is M c / I at its foot');
  ok(ss.topAt >= 0 && m.lines[ss.topAt].kind === 'beam' && m.lines[ss.topAt].a === ex.foot, tag + 'in the beam that starts at the joint', ss.topAt);
  let worst = -1, wv = 0; for (let v = 0; v < sk.nv; v++) if (ss.v[v] > wv) { wv = ss.v[v]; worst = v; }
  ok(Math.abs(sk.V[3 * worst + 2] - T.split) < 1e-6 && Math.abs(Math.abs(sk.V[3 * worst]) - T.D / 2) < 1e-6, tag + 'on the side pushed toward or away', Array.from(sk.V.slice(3 * worst, 3 * worst + 3)).join());

  // own weight: the mass and the tube above press through the joint
  const cg = X.defaults(ex); cg.pts = []; cg.g = 1; const rg = X.run(ex, cg), rho = cfg.mats[1].rho, w = (T.mass + rho * sec.A * (T.H - T.split)) * 9.81;
  ok(rg.ok, tag + 'solves under own weight', rg.msg);
  if (rg.ok) near(Math.abs(rg.parts.joint.f[2]), w, 2e-3, tag + 'the joint carries the weight of the nacelle and the tube above it');

  // ---------- 3. vibration modes ----------
  const md = X.runModes(ex, cfg, 6);
  ok(md.ok && md.modes.length >= 4, tag + 'the modes run', md.msg);
  if (md.ok) {
    const f = md.modes.filter((q) => !q.rigid).map((q) => q.f);
    near(f[0], f[1], 1e-3, tag + 'the first two modes are the same sway in two directions');
    const ref = ex.modeChecks(cfg); ok(f[0] < ref[0] && f[0] > 0.97 * ref[0], tag + 'at a little under the hand value (Rayleigh, a third of the tube with the mass)', f[0] + ' against ' + ref[0]);
    ok(f[2] > 4 * f[0], tag + 'the next ones lie well above');
    near(md.mass, T.mass + rho * (sec.A * (T.H - T.split) + Math.PI * (T.D - T.t) * T.t * T.split), 5e-3, tag + 'the mass is the tube and the nacelle');
    const c2 = X.defaults(ex), e2 = X.build('tower', lv, { tower: 'plain' }); e2.model.points[0].m = 4 * T.mass; const m2 = X.runModes(e2, c2, 2);
    ok(m2.ok && m2.modes[0].f < 0.62 * f[0], tag + 'four times the nacelle lowers the sway well', m2.ok && m2.modes[0].f);
  }

  // a thinner tube above: the beam follows the material of its part
  const c3 = X.defaults(ex); c3.mats[1].t = T.t / 2; const r3 = X.run(ex, c3);
  ok(r3.ok && r3.maxU > 1.25 * r.maxU && r3.maxU < 1.5 * r.maxU, tag + 'half the wall of the upper tube lets the top move about a third more', r3.ok && r3.maxU / r.maxU);
  // both walls doubled: the beam keeps the middle line of the meshed wall, so the check against theory still holds
  const c4 = X.defaults(ex); c4.mats[0].t = c4.mats[1].t = 2 * T.t; const r4 = X.run(ex, c4);
  ok(r4.ok && r4.checks.length === 3 && Math.abs(r4.checks[0].diff) < tol[0][lv] && Math.abs(r4.checks[2].diff) < 2 * tol[2][lv], tag + 'with both walls twice as thick the checks hold as well', r4.ok && r4.checks.map((c) => (c.diff * 100).toFixed(2)).join(' '));
  ex.sync(cfg);
});

// ---------- 4. the surface the parts are drawn with ----------
{
  const ex = X.build('tower', 1, { tower: 'plain' }), m = ex.model, sk = F.partSkin(m, 0.1), nq = sk.quad.length / 4;
  const seen = new Set(Array.from(sk.ql)); ok(sk.nv > 0 && nq > 0 && sk.ql.length === nq && sk.kind.length === nq && seen.size === m.lines.length + m.points.length, 'every part has its piece of the surface', seen.size);
  let rmax = 0, zlo = 1e9, zhi = -1e9;
  for (let q = 0; q < nq; q++) {
    if (sk.kind[q] !== 0) continue;
    for (let k = 0; k < 4; k++) { const v = sk.quad[4 * q + k], r = Math.hypot(sk.V[3 * v], sk.V[3 * v + 1]), z = sk.V[3 * v + 2]; rmax = Math.max(rmax, r); zlo = Math.min(zlo, z); zhi = Math.max(zhi, z); }
  }
  near(rmax, T.D / 2, 1e-6, 'a beam is drawn as the tube it stands for, at its own diameter'); ok(Math.abs(zlo - T.split) < 1e-5 && Math.abs(zhi - T.H) < 1e-5, 'from the joint to the top', zlo + ' ' + zhi);
  const cfg = X.defaults(ex), r = X.run(ex, cfg), mv = F.skinMotion(m, sk, r.U);
  const onBeam = new Uint8Array(sk.nv); for (let q = 0; q < nq; q++) if (sk.kind[q] === 0) for (let k = 0; k < 4; k++) onBeam[sk.quad[4 * q + k]] = 1;
  let dtop = 0, n = 0; for (let v = 0; v < sk.nv; v++) if (sk.node[v] === ex.top && onBeam[v]) { dtop += mv[3 * v]; n++; }
  near(dtop / n, r.U[6 * ex.top], 0.02, 'the drawn tube moves with its beam');
  const u = F.skinStress(m, sk, r.U, 'vm'); let nan = 0, fin = 0; for (let v = 0; v < sk.nv; v++) { if (u.v[v] !== u.v[v]) nan++; else fin++; }
  ok(fin > 0 && nan > 0, 'beams take a colour for their stress, links and the mass none', fin + ' ' + nan);
}

// ---------- 5. on the page ----------
(async () => {
  const toast = (t) => { const e = t.doc.getElementById('toastS'); return e.hidden ? '' : e.textContent; };
  let t = H.open({ hash: '#tower', storage: { 'femmobile3s.v1': JSON.stringify({ v: 1, ov: 3, opt: { tower: { tower: 'plain' } } }) } }); await t.wait(10); t.frame();
  ok(t.ex().id === 'tower' && t.ex().title === 'Tower with nacelle' && t.errors.length === 0, 'the page opens on the tower from its link', t.errors.join('|'));
  let b = t.api().buffers(), skin = 0, shell = 0; for (let i = 0; i < b.idb.length; i++) { if (b.idb[i] === SKID) skin++; else if (b.idb[i] > 0) shell++; }
  ok(skin > 2000 && shell > 2000, 'the picture shows the meshed wall and the beam as a tube', skin + ' ' + shell);
  t.click('#bSParams'); await t.wait(10);
  const info = t.text('meshSInfo');
  ok(/8 beams, 24 stiff links, 1 mass/.test(info), 'the mesh line counts the beams, the links and the mass', info);
  t.click('#modelS [data-xs]');
  t.api().solve(); ok(await until(() => !!t.ui().result && !t.api().busy()), 'it solves on the page');
  const r = t.ui().result; t.frame();
  ok(r.parts && Math.abs(r.checks[0].diff) < 0.01 && t.errors.length === 0, 'with its checks and the forces in its parts', t.errors.join('|'));
  ok(r.maxUAt >= 0 && Math.abs(r.maxU - Math.hypot(r.U[6 * t.ex().top], r.U[6 * t.ex().top + 1], r.U[6 * t.ex().top + 2])) < 1e-9 * r.maxU, 'the largest movement is at the top, on the beam');
  t.click('#bSDetails'); const body = t.text('detSBody'), tabs = Array.from(t.doc.querySelectorAll('#detSBody table'));
  ok(/Beams and other parts/.test(body) && /Stress in a beam or rod/.test(body) && /Force through the joint50\.0 kN/.test(body) && /Moment through the joint1400 kN·m/.test(body) && /mass of 30\.0 t/.test(body), 'Details lists the parts', body.slice(body.indexOf('Beams and other'), body.indexOf('Beams and other') + 300));
  ok(tabs.length === 4 && tabs[1].querySelectorAll('tr').length === 4 && /kN·m/.test(tabs[1].textContent) && !/NaN|undefined|Infinity/.test(body), 'beside the three checks, the joint moment in kN·m');
  ok(/8 beams, 24 stiff links, 1 mass/.test(body), 'and the calculation counts them');
  t.click('#detailsS [data-xs]');
  // a tap on the foot of the beam reads the stress of its wall
  { const fs = t.api().screen(t.ex().foot + 1); t.tapScreen(fs[0], fs[1]); t.frame();
    ok(t.ui().probe >= 0 && t.ui().nodeVm[t.ex().foot] > 12e6 && t.ui().nodeVm[t.ex().foot] < 14e6 && t.ui().nodeVm[t.ex().top] < 2e6, 'a tapped node of the beam reads the stress of its wall, largest at the joint', t.ui().probe + ' ' + t.ui().nodeVm[t.ex().foot]); }
  // the colours of the beam follow the result shown
  const tint = () => { const im = t.api().buffers(); let h = 0; for (let i = 0; i < im.idb.length; i++) if (im.idb[i] === SKID) h = (h * 31 + im.img.data[4 * i] + 7 * im.img.data[4 * i + 1] + 13 * im.img.data[4 * i + 2]) | 0; return h; };
  t.frame(); const h1 = tint();
  ok(t.api().modes(6) === true && t.ui().mode === 'modes' && t.ui().modes.list.length >= 4, 'Modes gives the vibration modes', toast(t));
  near(t.ui().modes.list[0].f, 0.846, 5e-3, 'the first at 0.85 Hz');
  t.frame(); ok(tint() !== h1 && t.errors.length === 0, 'and the tube swings with the mode', t.errors.join('|'));
  t.close();

  // heat and a run in time do not take beams yet: the page says so, and offers no run in time
  t = H.open({ hash: '#tower', storage: { 'femmobile3s.v1': JSON.stringify({ v: 1, ov: 3, opt: { tower: { tower: 'plain' } } }) } }); await t.wait(10); t.frame();
  t.click('#bSHeat'); await t.wait(10);
  ok(t.ui().mode !== 'heat' && /cannot take part in this kind of run yet/.test(toast(t)), 'Heat says that beams cannot take part yet', toast(t));
  t.api().solve(); await until(() => !!t.ui().result && !t.api().busy()); t.frame();
  ok(t.doc.getElementById('bSTime').hidden, 'and In time is not offered');
  // a force on the upper tube, by its name
  t.click('[data-ms="load"]'); t.click('[data-pk="part"]'); t.frame();
  const names = t.ex().regions.filter((q) => q.loads.length).map((q) => q.name).join();
  ok(names === 'Lower wall,Upper tube', 'the wall and the tube can each take a named force', names);
  t.close();

  // another example has no parts: nothing of this shows
  t = H.open({ hash: '#plate' }); await t.wait(10); t.frame();
  b = t.api().buffers(); skin = 0; for (let i = 0; i < b.idb.length; i++) if (b.idb[i] === SKID) skin++;
  t.api().solve(); await until(() => !!t.ui().result && !t.api().busy()); t.click('#bSDetails');
  ok(skin === 0 && !/Beams and other parts/.test(t.text('detSBody')) && !t.doc.getElementById('bSTime').hidden, 'an example without parts is as before');
  t.close();

  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('FAIL the test stopped: ' + (e && e.stack || e)); process.exit(1); });
