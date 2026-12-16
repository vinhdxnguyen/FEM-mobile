// Checks the wave and current loads on members (src/sea.js, and the way core.js puts them on a frame) against closed-form results.
// References: Dean and Dalrymple, Water Wave Mechanics for Engineers and Scientists, section 8.3 (forces on a pile from linear waves and
// Morison's equation); DNV-RP-C205 section 6.2 (Morison load on slender members) and 3.5.2 (Wheeler stretching); Wheeler (1970).
const FEM = require('../src/core.js');
const SEA = require('../src/sea.js');
let fails = 0, n = 0;
function ok(name, cond, extra) { n++; if (!cond) { fails++; console.log('FAIL', name, extra || ''); } else console.log('ok  ', name, extra || ''); }
function close(name, got, want, rel) { ok(name, Math.abs(got - want) <= (rel || 1e-6) * Math.abs(want) + 1e-12, `got ${got} want ${want}`); }
const PI = Math.PI, G = SEA.G, RHO = 1025;
const E = 210e9, A = 765.8e-4, I = 910600e-8;
const line = (id, a, b) => ({ id, kind: 'line', pts: [a, b], closed: false });
const pile = (top) => ({ prims: [line(1, [0, 0], [0, top || 30])], supports: [{ x: 0, y: 0, type: 'clamp' }], ploads: [], dloads: [], E, A, I });
const sea = (o) => Object.assign({ on: true, swl: 20, bed: 0, H: 2, T: 8, cur: 0, dir: 1, x0: 0, stretch: false, D: 1, mg: 0, CD: 0.65, CM: 1.6, rho: RHO }, o);

// 1. the wave number
{
  const h = 20, T = 8, k = SEA.waveNumber(T, h), w = 2 * PI / T;
  close('wave number satisfies w² = g k tanh(k h)', G * k * Math.tanh(k * h), w * w, 1e-12);
  close('wave of 8 s in 20 m is 88.77 m long', 2 * PI / k, 88.77, 1e-4);
  close('deep water: k = w²/g', SEA.waveNumber(4, 2000), (2 * PI / 4) ** 2 / G, 1e-12);
  close('shallow water: k = w/sqrt(g h)', SEA.waveNumber(60, 1), 2 * PI / 60 / Math.sqrt(G * 1), 2e-3);
  ok('no depth gives the deep-water value', SEA.waveNumber(8, 0) === (2 * PI / 8) ** 2 / G);
}

// 2. water motion at a point, against the Airy formulas
{
  const q = sea({}), o = SEA.prep(q), k = o.k, w = o.w, h = 20, x = 3, y = 12, tau = 0.7, z = y - 20;
  const f = SEA.flow(o, x, y, tau), th = k * x - tau, a = q.H / 2;
  close('horizontal velocity', f[0], a * w * Math.cosh(k * (z + h)) / Math.sinh(k * h) * Math.cos(th), 1e-12);
  close('vertical velocity', f[1], a * w * Math.sinh(k * (z + h)) / Math.sinh(k * h) * Math.sin(th), 1e-12);
  close('horizontal acceleration', f[2], a * w * w * Math.cosh(k * (z + h)) / Math.sinh(k * h) * Math.sin(th), 1e-12);
  close('vertical acceleration', f[3], -a * w * w * Math.sinh(k * (z + h)) / Math.sinh(k * h) * Math.cos(th), 1e-12);
  ok('nothing above the still water level without stretching', SEA.flow(o, 0, 20.5, 0) === null);
  ok('nothing below the sea bed', SEA.flow(o, 0, -0.5, 0) === null);
  const os = SEA.prep(sea({ stretch: true }));
  ok('with stretching the crest is wet', SEA.flow(os, 0, 20.9, 0) !== null && SEA.flow(os, 0, 21.1, 0) === null);
  ok('with stretching the trough is dry', SEA.flow(os, 0, 19.5, PI) === null);
  close('stretching: the surface moves as the still level did', SEA.flow(os, 0, 21, 0)[0], a * w / Math.tanh(k * h), 1e-9);
  // deep water takes the exponential form: the two forms agree where they meet
  const d1 = SEA.prep(sea({ swl: 400, T: 5 })), d2 = SEA.prep(sea({ swl: 400, T: 5 })); d2.deep = false;
  ok('deep-water form is used when k h is large', d1.deep === true);
  const fa = SEA.flow(d1, 1, 395, 0.3), fb = SEA.flow(d2, 1, 395, 0.3);
  close('deep-water form equals the general form', fa[0], fb[0], 1e-12); close('deep-water form, vertical', fa[1], fb[1], 1e-12);
}

// 3. a vertical pile: drag and inertia totals and their moments about the sea bed (Dean and Dalrymple 8.3)
const h = 20, H = 2, D = 1, k = SEA.waveNumber(8, h), kh = k * h;
const nn = 0.5 * (1 + 2 * kh / Math.sinh(2 * kh));
const FD = 0.65 * RHO * G * D * H * H * nn / 8;
const FI = 1.6 * RHO * (PI * D * D / 4) * (H / 2) * G * Math.tanh(kh);
const armI = h * (1 - (Math.cosh(kh) - 1) / (kh * Math.sinh(kh)));
const armD = (h * h / 4 + h * Math.sinh(2 * kh) / (4 * k) - (Math.cosh(2 * kh) - 1) / (8 * k * k)) / (h / 2 + Math.sinh(2 * kh) / (4 * k));
{
  let r = FEM.solve(Object.assign(pile(), { sea: sea({ CM: 0, phase: 0 }) }));
  ok('pile under drag solves', r.ok, r.msg);
  close('largest drag force = CD rho g D H² n / 8', r.sea.fx * 1e3, FD, 1e-6);
  close('drag moment about the sea bed', -r.sea.m * 1e3, FD * armD, 2e-3);
  close('the clamp carries the drag force', r.reactions[0].rx * 1e3, -FD, 1e-6);
  close('the clamp carries the drag moment', r.reactions[0].m * 1e3, FD * armD, 2e-3);
  r = FEM.solve(Object.assign(pile(), { sea: sea({ CD: 0, phase: 270 }) }));   // the phase is given in degrees; the water speeds up to the right a quarter period before the crest
  close('largest inertia force = CM rho (pi D²/4) (H/2) g tanh(kh)', r.sea.fx * 1e3, FI, 1e-6);
  close('inertia moment about the sea bed', -r.sea.m * 1e3, FI * armI, 2e-3);
  ok('no upward load on a vertical pile', Math.abs(r.sea.fy) < 1e-9);
  // both together: the worst instant found by the app against a fine scan of FD cos|cos| + FI sin
  r = FEM.solve(Object.assign(pile(), { sea: sea({}) }));
  let best = 0, bt = 0;
  for (let i = 0; i < 36000; i++) { const t = 2 * PI * i / 36000, f = Math.abs(FD * Math.cos(t) * Math.abs(Math.cos(t)) + FI * Math.sin(t)); if (f > best) { best = f; bt = t; } }
  close('worst instant: the largest total force', Math.abs(r.sea.fx) * 1e3, best, 1e-6);
  ok('worst instant: its phase', Math.abs(Math.abs(Math.cos(r.sea.phase * PI / 180)) - Math.abs(Math.cos(bt))) < 2e-3, r.sea.phase + ' vs ' + bt * 180 / PI);
  ok('wave length and depth are reported', Math.abs(r.sea.len - 2 * PI / k) < 1e-9 && r.sea.depth === 20);
  // the wave running the other way pushes the other way
  const r2 = FEM.solve(Object.assign(pile(), { sea: sea({ dir: -1 }) }));
  close('the wave running to the left pushes to the left', r2.sea.fx, -r.sea.fx, 1e-9);
  close('and bends the pile the other way', r2.maxVec[0], -r.maxVec[0], 1e-9);
}

// 4. current alone: a steady drag, and the cantilever's textbook deflection under it
{
  const U = 1.2, q = 0.5 * RHO * 0.65 * D * U * U, L = 30;
  const r = FEM.solve(Object.assign(pile(), { sea: sea({ H: 0, cur: U }) }));
  close('current: total drag = rho/2 CD D U² h', r.sea.fx * 1e3, q * h, 1e-9);
  close('current: moment = F h / 2', -r.sea.m * 1e3, q * h * h / 2, 1e-9);
  close('current: tip movement = q a^4/(8EI) + q a^3 (L - a)/(6EI)', r.maxDisp, q * h ** 4 / (8 * E * I) + q * h ** 3 * (L - h) / (6 * E * I), 1e-6);
  ok('current: no wave is reported', r.sea.len === 0);
  const rb = FEM.solve(Object.assign(pile(), { sea: sea({ H: 0, cur: -U }) }));
  close('a current against the wave direction pushes back', rb.sea.fx, -r.sea.fx, 1e-12);
  const rl = FEM.solve(Object.assign(pile(), { sea: sea({ H: 0, cur: U, dir: -1 }) }));
  close('the current is given along the wave: wave to the left, push to the left', rl.sea.fx, -r.sea.fx, 1e-12);
  // wave and current together at the crest, drag only: the two velocities add before squaring
  const o = SEA.prep(sea({ CM: 0, cur: U })), mesh = FEM.buildMesh(pile(), 24);
  let sum = 0; const N = 200000;
  for (let i = 0; i < N; i++) { const s = (i + 0.5) / N * h, u = U + (H / 2) * o.w * Math.cosh(k * s) / Math.sinh(kh); sum += 0.5 * RHO * 0.65 * D * u * Math.abs(u) * h / N; }
  close('wave on a current: drag of the summed velocity', SEA.total(mesh, SEA.elemLoads(mesh, sea({ CM: 0, cur: U }), 0, o), o)[0], sum, 1e-6);
}

// 5. Wheeler stretching: the profile is spread from the sea bed to the moving surface
{
  const eta = H / 2, mesh = FEM.buildMesh(pile(), 24), q = sea({ CM: 0, stretch: true }), o = SEA.prep(q);
  close('drag at the crest grows by (h + eta)/h', SEA.total(mesh, SEA.elemLoads(mesh, q, 0, o), o)[0], FD * (h + eta) / h, 1e-6);
  close('drag at the trough shrinks by (h - eta)/h', SEA.total(mesh, SEA.elemLoads(mesh, q, PI, o), o)[0], -FD * (h - eta) / h, 1e-6);
  const r = FEM.solve(Object.assign(pile(), { sea: sea({ stretch: true }) })), r0 = FEM.solve(Object.assign(pile(), { sea: sea({}) }));
  ok('stretching raises the worst force a little', Math.abs(r.sea.fx) > Math.abs(r0.sea.fx) && Math.abs(r.sea.fx) < 1.15 * Math.abs(r0.sea.fx), r.sea.fx + ' vs ' + r0.sea.fx);
}

// 6. marine growth and the coefficients
{
  const mesh = FEM.buildMesh(pile(), 24), mg = 0.05;
  const qd = sea({ CM: 0, mg }), qi = sea({ CD: 0, mg });
  close('growth: drag goes with the grown diameter', SEA.total(mesh, SEA.elemLoads(mesh, qd, 0), SEA.prep(qd))[0], FD * (D + 2 * mg) / D, 1e-6);
  close('growth: inertia goes with its square', SEA.total(mesh, SEA.elemLoads(mesh, qi, -PI / 2), SEA.prep(qi))[0], FI * ((D + 2 * mg) / D) ** 2, 1e-6);
  const q2 = sea({ CM: 0, CD: 1.05 });
  close('drag is proportional to CD', SEA.total(mesh, SEA.elemLoads(mesh, q2, 0), SEA.prep(q2))[0], FD * 1.05 / 0.65, 1e-9);
}

// 7. a horizontal brace under water: only the vertical water motion loads it
{
  const y = 12, x1 = -6, x2 = 9, tau = 0.4, z = y - 20;
  const m = { prims: [line(1, [x1, y], [x2, y])], supports: [], ploads: [], dloads: [], E, A, I }, mesh = FEM.buildMesh(m, 24);
  const q = sea({ CD: 0 }), o = SEA.prep(q), t = SEA.total(mesh, SEA.elemLoads(mesh, q, tau, o), o);
  const want = -RHO * 1.6 * (PI * D * D / 4) * (H / 2) * o.w * o.w * Math.sinh(k * (z + h)) / Math.sinh(kh) * (Math.sin(k * x2 - tau) - Math.sin(k * x1 - tau)) / k;
  close('brace: upward inertia load, integrated along the wave', t[1], want, 1e-6);
  ok('brace: no load along its own axis', Math.abs(t[0]) < 1e-9 * Math.abs(want));
}

// 8. an inclined member: only the part of the flow square to it counts (checked against a fine direct sum)
{
  const a = [-4, 2], b = [8, 17], tau = 1.1, q = sea({}), o = SEA.prep(q);
  const m = { prims: [line(1, a, b)], supports: [], ploads: [], dloads: [], E, A, I }, mesh = FEM.buildMesh(m, 24);
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / L, ty = (b[1] - a[1]) / L, N = 200000;
  let fx = 0, fy = 0;
  for (let i = 0; i < N; i++) {
    const s = (i + 0.5) / N, f = SEA.flow(o, a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s, tau);
    const ut = f[0] * tx + f[1] * ty, at = f[2] * tx + f[3] * ty, un = [f[0] - ut * tx, f[1] - ut * ty], an = [f[2] - at * tx, f[3] - at * ty], um = Math.hypot(un[0], un[1]);
    fx += (RHO * 1.6 * PI * D * D / 4 * an[0] + 0.5 * RHO * 0.65 * D * um * un[0]) * L / N;
    fy += (RHO * 1.6 * PI * D * D / 4 * an[1] + 0.5 * RHO * 0.65 * D * um * un[1]) * L / N;
  }
  const t = SEA.total(mesh, SEA.elemLoads(mesh, q, tau, o), o);
  close('inclined member: sideways total', t[0], fx, 1e-5); close('inclined member: upward total', t[1], fy, 1e-5);
  ok('inclined member: the load is square to it', Math.abs(t[0] * tx + t[1] * ty) < 1e-9 * Math.hypot(fx, fy));
}

// 9. a member that is not in the water, and one that only reaches it
{
  const dry = { prims: [line(1, [0, 25], [5, 25])], supports: [{ x: 0, y: 25, type: 'clamp' }], ploads: [{ x: 5, y: 25, fx: 0, fy: -1, m: 0 }], dloads: [], E, A, I };
  const r = FEM.solve(Object.assign(dry, { sea: sea({}) }));
  ok('a dry member takes no wave load', r.ok && r.sea.fx === 0 && r.sea.fy === 0);
  const half = FEM.solve(Object.assign(pile(10), { sea: sea({ H: 0, cur: 1 }) }));
  close('a pile that ends under water is loaded over its own length', half.sea.fx * 1e3, 0.5 * RHO * 0.65 * D * 10, 1e-9);
  const noLoad = FEM.solve({ prims: [line(1, [0, 25], [5, 25])], supports: [{ x: 0, y: 25, type: 'clamp' }], ploads: [], dloads: [], E, A, I, sea: sea({}) });
  ok('water that reaches nothing is no load', !noLoad.ok && noLoad.error === 'noload');
  const off = FEM.solve(Object.assign(pile(), { sea: sea({ on: false }) }));
  ok('water switched off is ignored', !off.ok && off.error === 'noload');
}

// 10. the water that moves along: added mass per metre, over the wet part only
{
  const mesh = FEM.buildMesh(pile(), 24), ma = SEA.addedMass(mesh, sea({})), per = RHO * 0.6 * PI / 4;
  let wet = 0, dryN = 0;
  mesh.elems.forEach((el, j) => { const top = Math.max(mesh.nodes[el.a].y, mesh.nodes[el.b].y); if (top <= 20 + 1e-9) { wet++; if (Math.abs(ma[j] - per) > 1e-9 * per) wet = -1e9; } else if (ma[j] !== 0) dryN++; });
  ok('added mass (CM - 1) rho pi D²/4 on every wet element, none above', wet === 16 && dryN === 0, wet + ' ' + dryN);
  const cross = FEM.buildMesh(pile(30), 24), mc = SEA.addedMass(cross, sea({ swl: 20.5 }));
  let tot = 0; cross.elems.forEach((el, j) => { tot += mc[j] * el.L; });
  close('an element cut by the water line takes its wet share', tot, per * 20.5, 1e-9);
  ok('no added mass when CM is 1', SEA.addedMass(mesh, sea({ CM: 1 })).every((v) => v === 0));
}

// 11. the load as a series in time gives back the load at any instant
{
  const mesh = FEM.buildMesh(pile(), 24), q = sea({ stretch: true, cur: 0.4 }), o = SEA.prep(q), ser = SEA.series(mesh, q, 48, 6, o);
  ok('series: six harmonics', ser.cos.length === 6 && ser.sin.length === 6 && Math.abs(ser.w - o.w) < 1e-12);
  let worst = 0, amp = 0, mean = 0;
  for (let i = 0; i < 96; i++) {
    const tau = 2 * PI * i / 96, ex = SEA.total(mesh, SEA.elemLoads(mesh, q, tau, o), o)[0];
    const el = Float64Array.from(ser.mean);
    for (let hh = 0; hh < 6; hh++) for (let j = 0; j < el.length; j++) el[j] += ser.cos[hh][j] * Math.cos((hh + 1) * tau) + ser.sin[hh][j] * Math.sin((hh + 1) * tau);
    const got = SEA.total(mesh, el, o)[0];
    worst = Math.max(worst, Math.abs(got - ex)); amp = Math.max(amp, Math.abs(ex)); mean += ex / 96;
  }
  ok('series: the total force is given back within 1.5 % of its peak at every instant', worst < 0.015 * amp, (worst / amp).toExponential(2));
  close('series: its mean is the mean over the wave', SEA.total(mesh, ser.mean, o)[0], mean, 1e-5);
  ok('series: a wave on a current has a mean push with the current', SEA.total(mesh, ser.mean, o)[0] > 0);
}

// 12. settings are made safe
{
  const c = SEA.clean(null);
  ok('defaults', c.on === false && c.swl === 10 && c.bed === 0 && c.H === 2 && c.T === 8 && c.CD === 0.65 && c.CM === 1.6 && c.rho === 1025 && c.stretch === true && c.dir === 1);
  const d = SEA.clean({ on: 1, swl: 'x', bed: 50, H: -3, T: 0, CD: 99, dir: -5, mg: 0.02 });
  ok('bad values take the usual ones', d.on === true && d.swl === 10 && d.H === 2 && d.T === 8 && d.CD === 0.65 && d.dir === -1 && d.mg === 0.02);
  ok('the sea bed is kept below the water level', d.bed < d.swl);
}

console.log(fails ? `\n${fails} of ${n} FAILED` : `\nall ${n} passed`);
process.exit(fails ? 1 : 0);
