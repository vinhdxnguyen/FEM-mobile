// Checks the insides of the wind turbine on the page: every part opens w/ internal and can be changed, each material has its boxes, the two sizes of the
// blade, the tower and the rotor keep their own settings, Section cuts the solid cells, and what an older version saved still opens.
// Run with NODE_PATH set to a folder that holds jsdom and @napi-rs/canvas, after build.js.
'use strict';
const H = require('./harnessS.js');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
async function until(f) { for (let i = 0; i < 2000; i++) { if (f()) return true; await new Promise((r) => setTimeout(r, 20)); } return false; }
const KEY = 'femmobile3s.v1', open = async (id, st) => { const t = H.open(Object.assign({ hash: '#' + id }, st ? { storage: { [KEY]: JSON.stringify(Object.assign({ v: 1, ov: 3 }, st)) } } : {})); await t.wait(10); t.frame(); return t; };
const solve = async (t) => { t.api().solve(); await until(() => !!t.ui().result && !t.api().busy()); t.frame(); return t.ui().result; };
const boxes = (t) => Array.from(t.doc.querySelectorAll('#matS input')).map((e) => e.getAttribute('data-mat')), toast = (t) => { const e = t.doc.getElementById('toastS'); return e.hidden ? '' : e.textContent; };
const drawn = (t) => { const s = t.surface(), d = s.getContext('2d').getImageData(0, 0, s.width, s.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n; };
(async () => {
  // ---------- 1. the turbine ----------
  let t = await open('turbine', { level: 0 }), r;
  ok(Object.values(t.ex().opt).join() === 'inside,inside,inside,inside' && t.errors.length === 0, 'the turbine opens with every inside', JSON.stringify(t.ex().opt) + t.errors.join('|'));
  t.click('#bSParams'); await t.wait(5);
  ok(t.ex().mats.length === 12 && boxes(t).join() === 't0,E0,nu0,rho0,t1,E1,nu1,rho1,t2,E2,nu2,rho2,t3,E3,nu3,rho3,t4,E4,nu4,rho4,E5,nu5,rho5,E6,nu6,rho6,t8,E7,nu7,rho7,t9,t10,t11,E9,nu9,rho9', 'each of its materials has its own boxes, the tower one steel for its wall and its platforms, the hull one for its three plates', boxes(t).join());
  ok(Array.from(t.doc.querySelectorAll('#matS details summary')).map((e) => e.textContent).join() === 'Blades,Hub,Tower,Floater' && (t.text('matS').match(/as drawn/g) || []).length === 2 && /Tower platforms, mm/.test(t.text('matS')), 'under the names of the parts, with the walls that are drawn marked');
  const was = t.cfg().mats.map((m) => m.E); t.setInput('#matS [data-mat="E1"]', '200', 'change'); ok(t.cfg().mats.every((m, i) => m.E === (i === 1 ? 200e9 : was[i])), 'a stiffness typed for the carbon is the carbon\'s alone', t.cfg().mats.map((m) => m.E / 1e9).join());
  t.setInput('#matS [data-mat="rho9"]', '8000', 'change'); ok([9, 10, 11].every((i) => t.cfg().mats[i].rho0 === 8000) && t.cfg().mats[8].rho === 7850, 'a density typed for the hull is that of its three plates');
  t.setInput('#matS [data-mat="nu5"]', '0.7', 'change'); ok(t.cfg().mats[5].nu === 0.3 && /Poisson/.test(toast(t)) && t.doc.querySelector('[data-mat="nu5"]').value === '0.3', 'a value that cannot be is refused and the box goes back');
  t.setInput('#matS [data-mat="t1"]', '120', 'change'); ok(Math.abs(t.cfg().mats[1].t - 0.12) < 1e-12, 'the caps can be made thicker');
  // a part changed for its plain one: the others keep what is typed for them, though their place in the list moves
  t.click('#partsS [data-po="blades:plain"]'); ok(t.cfg().mats.map((m) => m.name).slice(0, 3).join() === 'Skin,Web,Hub, cast iron' && t.cfg().mats.filter((m) => m.part === 'Floater').every((m) => m.rho0 === 8000), 'with plain blades the hull keeps its steel', t.cfg().mats.map((m) => m.name + ' ' + m.rho0).join());
  t.click('#partsS [data-po="blades:inside"]'); ok(t.cfg().mats[1].E === 114.5e9 && t.S().opt.turbine.blades === 'inside', 'and the layers come back as they start');
  t.click('#bSReset'); t.click('#modelS [data-xs]');
  r = await solve(t); ok(r && r.ok !== false && r.checks.length === 3 && r.checks.every((c) => Math.abs(c.diff) < 0.02) && t.errors.length === 0, 'it solves on the page', r ? r.checks.map((c) => c.diff.toFixed(4)).join() : toast(t));
  t.click('#bSDetails'); { const b = t.text('detSBody'); ok(/A mass of \d+(\.\d+)? t stands for the pitch drives and the spinner of the hub/.test(b) && /The ballast inside the hull, 14,\d\d\d t in all/.test(b) && /of the three layers shown/.test(b) && /at 90 % of their length/.test(b) && !/NaN|undefined|Infinity/.test(b), 'Details names the layers, the masses and the checks', b.slice(0, 300)); } t.click('#detailsS [data-xs]');
  for (const f of ['xx', 'zz', 'p1', 'p3']) for (const s of ['1', '0', '-1']) { t.setInput('#resSField', f, 'change'); t.click('[data-face="' + s + '"]'); t.frame(); } ok(t.errors.length === 0, 'the stresses of the three layers can be drawn', t.errors.join('|'));
  t.setInput('#resSField', 'vm', 'change');
  // Section cuts the cells of the tower and the hub: less of them is drawn on the far side, and nothing breaks with any field
  t.frame(); const whole = drawn(t); t.click('#tSClip'); t.frame(); const cut = drawn(t); ok(t.S().clip.on && cut < 0.95 * whole && t.errors.length === 0, 'Section cuts the turbine open', cut + ' of ' + whole);
  for (const f of ['u', 'xx', 'vm']) { t.setInput('#resSField', f, 'change'); t.frame(); } ok(t.errors.length === 0, 'and colours the cut faces', t.errors.join('|')); t.click('#tSClip');
  ok(t.api().modes(8) === true && t.ui().modes.list.length === 8 && Math.abs(t.ui().modes.list[0].f - 0.0096) < 3e-4, 'its modes begin with the slow drift', toast(t)); t.frame(); ok(t.errors.length === 0, 'drawn without an error', t.errors.join('|'));
  t.close();
  // ---------- 2. saved by an older version ----------
  t = await open('turbine', { ov: 2, level: 0, opt: { turbine: { tower: 'beam', floater: 'inside' } }, cfg: { turbine: { sup: {}, loads: [{ r: 'Tip 1', k: 'f', v: 5e3, d: [0, 1, 0] }], mats: [{ name: 'Skin', E: 30e9, nu: 0.3, rho: 1900, t: 0.03 }, {}, {}, { name: 'Tower wall at the foot', E: 210e9, nu: 0.3, rho: 7850, t: 0.07 }] } } });
  ok(Object.values(t.ex().opt).join() === 'inside,inside,inside,inside' && t.cfg().loads.filter((l) => l.v).length === 1 && t.cfg().mats[0].E === 28.7e9 && t.errors.length === 0, 'what an older version saved opens w/ internal, with its loads and without the plain blade\'s glass', JSON.stringify(t.ex().opt));
  t.close();
  // ---------- 3. the parts by themselves, in two sizes ----------
  for (const [id, len, small, load] of [['blade', 117, 20, 'Lower skin'], ['tower', 129.582, 40, ''], ['rotor', 241, 41, 'Blade 1']]) {
    t = await open(id); const span = () => { const X = t.ex().model.X; let lo = Infinity, hi = -Infinity, k = id === 'blade' ? 0 : 2; for (let i = k; i < X.length; i += 3) { lo = Math.min(lo, X[i]); hi = Math.max(hi, X[i]); } return hi - lo; };
    ok(t.ex().opt[id] === 'inside' && span() > 0.72 * len && t.errors.length === 0, id + ' opens as the part of the large turbine', span());
    r = await solve(t); ok(r && r.checks.length > 0 && r.checks.every((c) => Math.abs(c.diff) < 0.022) && r.maxU < 0.05 * 1.5 * len, id + ' solves as it opens, with its checks', r && r.checks.map((c) => c.diff.toFixed(4)).join());
    t.click('#bSParams'); await t.wait(5); ok((id === 'tower' ? boxes(t).join() === 't1,E,nu,rho' : boxes(t).length >= 20) && t.doc.querySelectorAll('#matS details').length === (id === 'rotor' ? 2 : 0), id + ': a row of boxes for each material', boxes(t).join());
    const first = t.doc.querySelector('#matS input'), key = first.getAttribute('data-mat'); t.setInput('#matS [data-mat="' + (id === 'tower' ? 'E' : key) + '"]', '55', 'change');
    await until(() => !!t.ui().result && !t.api().busy()); const mine = JSON.stringify(t.cfg().mats); t.click('#partsS [data-po="' + id + ':plain"]');
    ok(t.ex().opt[id] === 'plain' && span() < 1.3 * small && /^$|^Solving/.test(toast(t)) && JSON.stringify(t.cfg().loads) === JSON.stringify(t.ex().def.loads) && t.cfg().mats.every((m, i) => m.E === t.ex().mats[i].E), id + ': the plain one is the small one, with its own loads and nothing said', span() + ' ' + toast(t));
    ok(await until(() => !!t.ui().result && !t.api().busy()), id + ': the plain one is solved in its place'); ok(t.ui().result.checks.length > 0 && t.errors.length === 0, id + ': with its checks', t.errors.join('|'));
    t.click('#partsS [data-po="' + id + ':inside"]'); ok(JSON.stringify(t.cfg().mats) === mine, id + ': back to the large one, what was typed is still there'); await until(() => !!t.ui().result && !t.api().busy());
    const store = {}; for (let i = 0; i < t.win.localStorage.length; i++) { const k = t.win.localStorage.key(i); store[k] = t.win.localStorage.getItem(k); } t.close();
    const u = H.open({ hash: '#' + id, storage: store }); await u.wait(10); u.frame(); ok(JSON.stringify(u.cfg().mats) === mine && u.errors.length === 0, id + ': and the page comes back with it'); u.close();
  }
  // ---------- 4. inside the tower: with the section open a node, a side and a face of a platform can be picked and loaded ----------
  t = await open('tower', { clip: { on: true, axis: 0, f: 0.5, sgn: 1 }, az: 0.5, el: 0.5 });
  { const m = t.ex().model, p = t.ex().blocks[2], cam = t.cam(), near = []; for (let e = 0; e < p.ne; e++) { const c = [0, 1, 2, 3].map((k) => m.conn[4 * (p.e0 + e) + k]); if (c.every((n) => m.X[3 * n] < -0.3)) near.push(c); }
    const at = () => near.map((c) => c.map((n) => t.api().screen(n)).reduce((a, s) => [a[0] + s[0] / 4, a[1] + s[1] / 4], [0, 0])), q0 = at()[near.length >> 1]; cam.ox = 195 - 8 * (q0[0] - cam.ox); cam.oy = 260 - 8 * (q0[1] - cam.oy); cam.s *= 8; cam.auto = false; t.frame();
    t.click('[data-ms="select"]'); t.click('[data-sf="f"]'); t.frame(); const q = at()[near.length >> 1]; t.tapScreen(q[0], q[1]); ok(t.ui().sels.f.length === 1 && Math.abs(t.ui().sels.f[0].at[2] - m.X[3 * p.nodes[0] + 2]) < 1e-6, 'a tap through the section picks a plate of a platform', JSON.stringify(t.ui().sels.f));
    t.click('[data-ms="load"]'); t.click('[data-pkind="load"]'); const n0 = t.cfg().pts.length; ok(n0 === 2, 'and it can be loaded', n0); r = await solve(t); ok(!!r && t.errors.length === 0, 'and solved', toast(t) + t.errors.join('|')); }
  ok(t.ex().regions.map((q) => q.name).join() === 'Base,Platform 1,Platform 2,Platform 3,Platform 4,Platform 5,Flange 26 m up,Flange 52 m up,Flange 78 m up,Flange 104 m up,Tower top', 'the tower has its named places', t.ex().regions.map((q) => q.name).join());
  t.close();
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('FAIL the test stopped: ' + (e && e.stack || e)); process.exit(1); });
