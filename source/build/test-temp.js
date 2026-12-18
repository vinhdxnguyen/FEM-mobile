// Checks a change of temperature as a load on the 2D sketch: the solver against hand results, then the Load row on the page.
const FEM = require('../src/core.js');
const { open } = require('./harness');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
function close(name, got, want, rel) { ok(Math.abs(got - want) <= (rel || 1e-6) * Math.abs(want) + 1e-9, name, 'got ' + got + ' want ' + want); }

const E = 210e9, A = 28.5e-4, I = 1943e-8, AL = 12e-6;
const M = (o) => Object.assign({ prims: [], supports: [], ploads: [], dloads: [], E, A, I, alpha: AL, rho: 7850 }, o);
const line = (id, a, b) => ({ id, kind: 'line', pts: [a, b], closed: false });
const temp = (prim, t) => ({ id: 100 + prim, prim, dir: 'temp', t });
const N = (r, prim) => r.elems.filter((e) => e.prim === prim).map((e) => e.fs[0][0]);

// 1. a bar held at both ends cannot grow: N = -E A alpha dT, no movement
{
  const r = FEM.solve(M({ prims: [line(1, [0, 0], [4, 0])], supports: [{ x: 0, y: 0, type: 'pin' }, { x: 4, y: 0, type: 'pin' }], dloads: [temp(1, 30)] }));
  const want = -E * A * AL * 30;
  ok(r.ok, 'held bar solves', JSON.stringify(r.msg));
  N(r, 1).forEach((n) => close('held bar squeezed by E A alpha dT', n, want));
  ok(r.maxDisp < 1e-9, 'held bar does not move', r.maxDisp);
  const r0 = r.reactions.filter((q) => q.x === 0)[0], r4 = r.reactions.filter((q) => q.x === 4)[0];
  close('reaction at the left end pushes back', r0.rx, 215.46, 1e-4); close('reaction at the right end pushes back', r4.rx, -215.46, 1e-4);
  ok(Math.abs(r.sums.rx) < 1e-6 && Math.abs(r.sums.ry) < 1e-6 && Math.abs(r.sums.fx) < 1e-9 && Math.abs(r.sums.fy) < 1e-9, 'reactions balance and no outside load is counted', JSON.stringify(r.sums));
}
// 2. cooling pulls
{
  const r = FEM.solve(M({ prims: [line(1, [0, 0], [4, 0])], supports: [{ x: 0, y: 0, type: 'pin' }, { x: 4, y: 0, type: 'pin' }], dloads: [temp(1, -20)] }));
  N(r, 1).forEach((n) => close('cooled held bar is pulled', n, E * A * AL * 20));
}
// 3. a bar free at one end grows by alpha dT L and carries nothing
{
  const r = FEM.solve(M({ prims: [line(1, [0, 0], [4, 0])], supports: [{ x: 0, y: 0, type: 'clamp' }], dloads: [temp(1, 30)] }));
  ok(r.ok, 'free bar solves');
  close('free bar grows by alpha dT L', r.maxDisp, AL * 30 * 4);
  ok(N(r, 1).every((n) => Math.abs(n) < 1e-3), 'free bar carries no force', N(r, 1).join(' '));
  ok(Math.abs(r.reactions[0].rx) < 1e-6 && Math.abs(r.reactions[0].m) < 1e-6, 'free bar has no reaction', JSON.stringify(r.reactions));
}
// 4. a sloped bar held at both ends: same force along the bar, reactions along it
{
  const r = FEM.solve(M({ prims: [line(1, [0, 0], [3, 4])], supports: [{ x: 0, y: 0, type: 'pin' }, { x: 3, y: 4, type: 'pin' }], dloads: [temp(1, 30)] }));
  const want = -E * A * AL * 30;
  N(r, 1).forEach((n) => close('sloped held bar', n, want, 1e-5));
  const q = r.reactions.filter((x) => x.x === 0)[0];
  close('sloped bar reaction x', q.rx, -want * 0.6 / 1e3, 1e-4); close('sloped bar reaction y', q.ry, -want * 0.8 / 1e3, 1e-4);
}
// 5. nothing to solve without a change, or without an expansion; an unknown member is ignored
{
  const sup = [{ x: 0, y: 0, type: 'pin' }, { x: 4, y: 0, type: 'pin' }];
  ok(!FEM.solve(M({ prims: [line(1, [0, 0], [4, 0])], supports: sup, dloads: [temp(1, 0)] })).ok, 'zero change is no load');
  ok(!FEM.solve(M({ prims: [line(1, [0, 0], [4, 0])], supports: sup, dloads: [temp(1, 30)], alpha: 0 })).ok, 'zero expansion is no load');
  ok(!FEM.solve(M({ prims: [line(1, [0, 0], [4, 0])], supports: sup, dloads: [temp(1, 30)], alpha: undefined })).ok, 'missing expansion is no load');
  ok(!FEM.solve(M({ prims: [line(1, [0, 0], [4, 0])], supports: sup, dloads: [temp(7, 30)] })).ok, 'a change on a member that is gone is no load');
  ok(!FEM.solve(M({ prims: [line(1, [0, 0], [4, 0])], supports: sup, dloads: [{ id: 5, prim: 1, dir: 'temp', t: NaN }] })).ok, 'a change that is not a number is no load');
}
// 6. temperature and a point load add up
{
  const base = { prims: [line(1, [0, 0], [4, 0])], supports: [{ x: 0, y: 0, type: 'clamp' }, { x: 4, y: 0, type: 'pin' }] };
  const a = FEM.solve(M(Object.assign({}, base, { ploads: [{ x: 2, y: 0, fx: 0, fy: -10, m: 0 }] })));
  const b = FEM.solve(M(Object.assign({}, base, { dloads: [temp(1, 30)] })));
  const c = FEM.solve(M(Object.assign({}, base, { ploads: [{ x: 2, y: 0, fx: 0, fy: -10, m: 0 }], dloads: [temp(1, 30)] })));
  const qa = a.reactions.filter((q) => q.x === 0)[0], qb = b.reactions.filter((q) => q.x === 0)[0], qc = c.reactions.filter((q) => q.x === 0)[0];
  close('reactions add up: rx', qc.rx, qa.rx + qb.rx, 1e-6); close('reactions add up: ry', qc.ry, qa.ry + qb.ry, 1e-6); close('reactions add up: m', qc.m, qa.m + qb.m, 1e-6);
  close('a surface load beside it is still counted', FEM.solve(M(Object.assign({}, base, { dloads: [temp(1, 30), { id: 3, prim: 1, w: 5, dir: 'down' }] }))).sums.fy, -20, 1e-6);
}
// 7. portal frame with a warmed beam: the legs are bent, everything balances, the beam is squeezed by less than a fully held bar
{
  const prims = [line(1, [0, 0], [0, 3]), line(2, [0, 3], [5, 3]), line(3, [5, 3], [5, 0])];
  const r = FEM.solve(M({ prims, supports: [{ x: 0, y: 0, type: 'clamp' }, { x: 5, y: 0, type: 'clamp' }], dloads: [temp(2, 40)] }));
  ok(r.ok, 'portal solves');
  ok(Math.abs(r.sums.rx) < 1e-6 && Math.abs(r.sums.ry) < 1e-6, 'portal reactions balance', JSON.stringify(r.sums));
  const nb = N(r, 2)[0], full = -E * A * AL * 40;
  ok(nb < 0 && nb > full * 0.2, 'portal beam squeezed, far less than a held bar', nb + ' against ' + full);
  const q0 = r.reactions.filter((q) => q.x === 0)[0], q5 = r.reactions.filter((q) => q.x === 5)[0];
  ok(q0.rx > 0 && Math.abs(q0.rx + q5.rx) < 1e-6 && Math.abs(q0.m) > 1, 'portal legs pushed apart and bent', JSON.stringify([q0, q5]));
  close('portal beam force equals the push at the feet', -nb / 1e3, q0.rx, 1e-4);
  const one = FEM.solve(M({ prims, supports: [{ x: 0, y: 0, type: 'clamp' }, { x: 5, y: 0, type: 'clamp' }], dloads: [temp(1, 40), temp(2, 40), temp(3, 40)] }));
  ok(one.ok && one.maxDisp > r.maxDisp, 'all members warmed lifts the frame as well');
}
// 8. a curved member is warmed element by element
{
  const pts = []; for (let i = 0; i <= 16; i++) pts.push([2 - 2 * Math.cos(Math.PI * i / 16), 2 * Math.sin(Math.PI * i / 16)]);
  const r = FEM.solve(M({ prims: [{ id: 1, kind: 'arc', pts, closed: false }], supports: [{ x: 0, y: 0, type: 'pin' }, { x: 4, y: 0, type: 'pin' }], dloads: [temp(1, 30)] }));
  ok(r.ok && r.maxDisp > 0 && Math.abs(r.sums.rx) < 1e-6 && Math.abs(r.sums.ry) < 1e-6, 'warmed arch solves and balances', r.ok && JSON.stringify(r.sums));
}
// 9. a run in time leaves the temperature out
{
  const base = { prims: [line(1, [0, 0], [4, 0])], supports: [{ x: 0, y: 0, type: 'clamp' }], ploads: [{ x: 4, y: 0, fx: 0, fy: -10, m: 0 }] };
  const a = FEM.timeRun(M(base), { how: 'sudden', zeta: 0, planOnly: true }), b = FEM.timeRun(M(Object.assign({}, base, { dloads: [temp(1, 30)] })), { how: 'sudden', zeta: 0, planOnly: true });
  ok(a.ok && b.ok && JSON.stringify(a.plan || a) === JSON.stringify(b.plan || b), 'run in time is planned the same with a temperature change');
  const c = FEM.timeRun(M({ prims: base.prims, supports: base.supports, dloads: [temp(1, 30)] }), { how: 'sudden', zeta: 0, planOnly: true });
  ok(!c.ok && c.error === 'coldonly' && /other than a change of temperature/.test(c.msg), 'a temperature change alone gives nothing to run in time, and the message says why', JSON.stringify(c.msg));
}
// 10. a warmed member drawn over another keeps its change where the two overlap
{
  const sup = [{ x: 0, y: 0, type: 'pin' }, { x: 4, y: 0, type: 'pin' }], want = -E * A * AL * 30;
  let r = FEM.solve(M({ prims: [line(1, [0, 0], [4, 0]), line(2, [0, 0], [4, 0])], supports: sup, dloads: [temp(2, 30)] }));
  ok(r.ok, 'change on the upper of two identical members is found', JSON.stringify(r.msg));
  if (r.ok) r.elems.filter((e) => !e.dup).forEach((e) => close('overlapped member squeezed once', e.fs[0][0], want));
  r = FEM.solve(M({ prims: [line(1, [0, 0], [4, 0]), line(2, [0, 0], [4, 0])], supports: sup, dloads: [temp(1, 30), temp(2, 30)] }));
  r.elems.filter((e) => !e.dup).forEach((e) => close('both warmed is not counted twice', e.fs[0][0], want));
  r = FEM.solve(M({ prims: [line(1, [0, 0], [4, 0]), line(2, [0, 0], [4, 0])], supports: sup, dloads: [temp(1, 30), temp(2, -50)] }));
  r.elems.filter((e) => !e.dup).forEach((e) => close('the member that was kept keeps its own change', e.fs[0][0], want));
}

// ---------- the page ----------
(async () => {
  const D = (t, id) => t.doc.getElementById(id);
  let t = open(); await t.wait(120);
  ok(t.errors.length === 0, 'no load errors', t.errors);
  t.click('#bMenu'); t.click('[data-ex="cantilever"]');
  let S = t.S();
  ok(S.prims.length === 1, 'example loaded');
  const pid = S.prims[0].id, a = S.prims[0].pts[0], b = S.prims[0].pts[S.prims[0].pts.length - 1], mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  t.click('#tools button[data-mode="load"]');
  ok(t.buttons('#oLoad .seg').slice(0, 3).join('|') === 'Point load|Surface load|Temperature', 'Temperature sits beside the two load kinds', t.buttons('#oLoad .seg'));
  ok(D(t, 'bTempAll').hidden, 'All members hidden for other kinds');
  t.click('[data-kind="temp"]');
  ok(t.ui().kind === 'temp' && t.text('loadUnit') === '\u00b0C' && D(t, 'loadVal').value === '30', 'temperature kind shows degrees and 30', t.text('loadUnit') + ' ' + D(t, 'loadVal').value);
  ok(D(t, 'dirs').hidden && D(t, 'pick2').hidden && D(t, 'vec2').hidden && !D(t, 'bTempAll').hidden, 'no direction buttons, All members shown');
  ok(!D(t, 'loadVal').hasAttribute('min') && D(t, 'loadVal').getAttribute('aria-label') === 'Change of temperature', 'value may be negative');
  ok(/Type the change of temperature/.test(t.text('toastText')), 'toast says what to do', t.text('toastText'));
  const before = t.S().dloads.length + t.S().ploads.length;
  t.tapWorld(mid, [3, -6]);
  let T = t.S().dloads.filter((d) => d.dir === 'temp');
  ok(T.length === 1 && T[0].prim === pid && T[0].t === 30 && T[0].w === undefined, 'tap puts +30 on the member', JSON.stringify(t.S().dloads));
  ok(/\+30 \u00b0C put on the member/.test(t.text('toastText')), 'toast names the change', t.text('toastText'));
  t.tapWorld(mid);
  ok(t.S().dloads.filter((d) => d.dir === 'temp').length === 1 && /already has that change/.test(t.text('toastText')), 'same tap again adds nothing', t.text('toastText'));
  t.setInput('loadVal', '-20');
  ok(t.ui().tVal === -20, 'negative value kept');
  t.tapWorld(mid);
  T = t.S().dloads.filter((d) => d.dir === 'temp');
  ok(T.length === 1 && T[0].t === -20 && /\u221220 \u00b0C/.test(t.text('toastText')), 'tap with a new value changes it', JSON.stringify(T) + t.text('toastText'));
  t.click('#bUndo');
  ok(t.S().dloads.filter((d) => d.dir === 'temp')[0].t === 30, 'undo brings the old value back');
  t.setInput('loadVal', '');
  t.tapWorld(mid);
  ok(/Enter a change of temperature first/.test(t.text('toastText')) && t.S().dloads.filter((d) => d.dir === 'temp')[0].t === 30, 'empty value is refused', t.text('toastText'));
  t.setInput('loadVal', '5000'); t.click('#bTempAll');
  ok(/at most 2000/.test(t.text('toastText')) && t.S().dloads.filter((d) => d.dir === 'temp')[0].t === 30, 'too large a value is refused');
  t.setInput('loadVal', '30');
  t.tapWorld([mid[0], mid[1] + 3]);
  ok(/Tap a line, arc or circle/.test(t.text('toastText')), 'tap away from a member adds nothing');
  // other kinds keep working beside it
  t.click('[data-kind="surface"]');
  ok(t.text('loadUnit') === 'kN/m' && !D(t, 'dirs').hidden && D(t, 'bTempAll').hidden && D(t, 'loadVal').getAttribute('min') === '0' && D(t, 'loadVal').value === '5', 'surface load row comes back', t.text('loadUnit') + ' ' + D(t, 'loadVal').value);
  t.tapWorld(mid);
  ok(t.S().dloads.filter((d) => d.dir !== 'temp' && d.prim === pid).length === 1 && t.S().dloads.filter((d) => d.dir === 'temp')[0].t === 30, 'a surface load sits beside the temperature change', JSON.stringify(t.S().dloads));
  t.click('[data-kind="point"]');
  ok(t.text('loadUnit') === 'kN' && D(t, 'loadVal').value === '10', 'point load row comes back');
  // solve: a cantilever is free to grow, so the tip load answer is unchanged in its reactions
  t.click('#bSolve'); await t.wait(60);
  ok(t.ui().mode === 'result' && t.ui().result && t.ui().result.nTemp === 1, 'solves with a temperature change', t.text('toastText'));
  t.click('#bDetails');
  ok(/Temperature/.test(t.text('detBody')) && /1 member has a change of temperature/.test(t.text('detBody')) && /12 millionths/.test(t.text('detBody')) && /2\.52 MPa/.test(t.text('detBody')), 'details explain the temperature', t.text('detBody').slice(-700));
  t.png('out/temp-01.png');
  ok(t.texts.some((x) => /\u0394T \+30 \u00b0C/.test(x)), 'the change is written on the member', t.texts.slice(-12).join(' | '));
  // save and reopen
  const saved = t.win.localStorage.getItem('femmobile.v1');
  ok(/"dir":"temp","t":30/.test(saved) && /"al":12/.test(saved), 'saved with the sketch', saved.slice(0, 300));
  t.close();
  t = open({ storage: { 'femmobile.v1': saved } }); await t.wait(120);
  ok(t.S().dloads.filter((d) => d.dir === 'temp' && d.t === 30).length === 1 && t.win.FEMSketch.cfg.al === 12, 'restored after reopening');
  // erase removes it first, then the member
  t.click('#tools button[data-mode="load"]'); t.click('[data-kind="temp"]');
  const S2 = t.S(), n0 = S2.dloads.length;
  t.click('#tools button[data-mode="erase"]');
  t.tapWorld(mid);
  ok(t.S().dloads.length < n0 && t.S().prims.length === 1 && /Surface load and temperature change removed/.test(t.text('toastText')), 'erase takes the loads off the member first and names both', t.text('toastText'));
  t.click('#bUndo');
  ok(t.S().dloads.length === n0, 'undo brings them back');
  t.close();

  // a sketch saved before the expansion existed takes the preset's value
  const old = JSON.parse(saved); delete old.cfg.al; old.cfg.E = 70; old.cfg.A = 5.64; old.cfg.I = 20.8;
  t = open({ storage: { 'femmobile.v1': JSON.stringify(old) } }); await t.wait(120);
  ok(t.win.FEMSketch.cfg.al === 23, 'old saved copy with aluminium gets 23', t.win.FEMSketch.cfg.al);
  t.close();
  old.cfg.E = 33; old.cfg.A = 100; old.cfg.I = 100;
  t = open({ storage: { 'femmobile.v1': JSON.stringify(old) } }); await t.wait(120);
  ok(t.win.FEMSketch.cfg.al === 10, 'old saved copy with its own values gets the usual one for that stiffness', t.win.FEMSketch.cfg.al);
  t.close();

  // a beam held at both ends, drawn fresh: All members, solve, stress = E alpha dT
  t = open(); await t.wait(120);
  t.strokeWorld([[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]]);
  if (!t.hidden('fit')) t.clickText('#fitBtns', t.buttons('#fitBtns')[0]);
  t.strokeWorld([[4, 0], [4, 1], [4, 2], [4, 3]]);
  if (!t.hidden('fit')) t.clickText('#fitBtns', t.buttons('#fitBtns')[0]);
  ok(t.S().prims.length === 2, 'two members drawn', JSON.stringify(t.S().prims));
  t.click('#tools button[data-mode="support"]'); t.click('[data-sup="pin"]'); t.tapWorld([0, 0]); t.tapWorld([4, 0]); t.tapWorld([4, 3]);
  ok(t.S().supports.length === 3, 'three pins');
  t.click('#tools button[data-mode="load"]'); t.click('[data-kind="temp"]');
  t.click('#bTempAll');
  T = t.S().dloads.filter((d) => d.dir === 'temp');
  ok(T.length === 2 && T.every((d) => d.t === 30) && /put on all 2 members/.test(t.text('toastText')), 'All members warms both', t.text('toastText'));
  t.click('#bTempAll');
  ok(t.S().dloads.filter((d) => d.dir === 'temp').length === 2, 'All members again does not double them');
  t.click('#bSolve'); await t.wait(60);
  const r = t.ui().result;
  ok(r && r.ok !== false && t.ui().mode === 'result', 'held members solve on the page', t.text('toastText'));
  if (r) {
    const want = -210e9 * 28.5e-4 * 12e-6 * 30;
    ok(r.elems.every((e) => Math.abs(e.fs[0][0] - want) < 1e-3 * Math.abs(want)), 'every element squeezed by E A alpha dT', r.elems[0].fs[0][0] + ' want ' + want);
  }
  t.click('#bDetails');
  ok(/2 members have a change of temperature/.test(t.text('detBody')), 'details count the members');
  // the expansion field in the menu
  t.click('#bMenu');
  ok(D(t, 'inAl').value === '12' && D(t, 'preset').value === '0', 'expansion shown with the preset', D(t, 'inAl').value + ' ' + D(t, 'preset').value);
  const pre = D(t, 'preset'); pre.value = '2'; pre.dispatchEvent(new t.win.Event('change', { bubbles: true }));
  ok(t.win.FEMSketch.cfg.al === 23 && D(t, 'inAl').value === '23', 'aluminium preset sets 23', t.win.FEMSketch.cfg.al);
  t.setInput('inAl', '17', 'change');
  ok(t.win.FEMSketch.cfg.al === 17, 'typed expansion is kept', t.win.FEMSketch.cfg.al);
  ok(t.win.FEMSketch.x.model().alpha === 17e-6, 'model carries it per degree', t.win.FEMSketch.x.model().alpha);
  ok(t.errors.length === 0, 'no errors on the page', t.errors);
  t.close();

  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('FAIL the test stopped: ' + (e && e.stack || e)); process.exit(1); });
