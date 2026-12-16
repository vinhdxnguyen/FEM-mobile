// Checks the response in time (Newmark steps in core-rs/src/transient.rs, driven by src/dyn.js and core.js) against known answers.
// References: Chopra, Dynamics of Structures, chapters 3 to 5 (step, ramp and harmonic loads on one mass and spring; Newmark's method);
// Clough and Penzien, Dynamics of Structures; the first period of a clamped beam, 2 pi L² / 3.516 sqrt(rho A / E I).
// The core's own tests (cargo test) cover one mass and spring exactly; here whole structures are run through the page's code.
const path = require('path');
const FEM = require('../src/core.js');
const DYN = require('../src/dyn.js');
const FS = require('../src/core3s.js');
const X = require('../src/models3s.js');
let fails = 0, n = 0;
function ok(name, cond, extra) { n++; if (!cond) { fails++; console.log('FAIL', name, extra || ''); } else console.log('ok  ', name, extra || ''); }
function close(name, got, want, rel) { ok(name, Math.abs(got - want) <= (rel || 1e-6) * Math.abs(want) + 1e-300, `got ${got} want ${want}`); }
function within(name, got, lo, hi) { ok(name, got >= lo && got <= hi, `got ${got}, wanted ${lo} to ${hi}`); }
const PI = Math.PI;
const E = 210e9, A = 28.5e-4, I = 1943e-8, RHO = 7850, L = 4;
const line = (id, a, b) => ({ id, kind: 'line', pts: [a, b], closed: false });
const beam = (o) => Object.assign({ prims: [line(1, [0, 0], [L, 0])], supports: [{ x: 0, y: 0, type: 'clamp' }], ploads: [{ x: L, y: 0, fx: 0, fy: -10, m: 0 }], dloads: [], E, A, I, rho: RHO }, o);
function all(r) { while (!r.done) if (!r.go(50)) break; return r.state(); }
function maxOf(a, from) { let m = 0; for (let i = from || 0; i < a.length; i++) if (a[i] > m) m = a[i]; return m; }

/* ---------- 1. small helpers ---------- */
{
  const rd = DYN.rayleigh(0.05, 10, 50);
  close('Rayleigh damping gives the ratio at the first frequency', rd.alpha / (2 * 10) + rd.beta * 10 / 2, 0.05, 1e-12);
  close('and at the second', rd.alpha / (2 * 50) + rd.beta * 50 / 2, 0.05, 1e-12);
  ok('no damping asked, none given', DYN.rayleigh(0, 10, 50).alpha === 0 && DYN.rayleigh(0, 10, 50).beta === 0);
  const ramp = DYN.timeFn('ramp', 2), pulse = DYN.timeFn('pulse', 2), har = DYN.timeFn('harmonic', 2), sud = DYN.timeFn('sudden'), std = DYN.timeFn('steady');
  ok('load in time: at once, rising, pulse', sud(0.001) === 1 && std(0) === 1 && ramp(1) === 0.5 && ramp(3) === 1 && pulse(1) === 1 && pulse(2.5) === 0);
  close('load in time: swinging', har(0.5), Math.sin(2 * PI * 0.5 / 2), 1e-12);
  const pl = DYN.plan(1, 0, 10, 4000, 240);
  ok('plan: 20 steps to the own period', pl.steps === 200 && Math.abs(pl.dt - 0.05) < 1e-12 && pl.every === 1 && pl.frames === 201);
  const pc = DYN.plan(0.001, 0, 10, 4000, 240);
  ok('plan: the cap on steps holds', pc.steps === 4000 && pc.every === 17 && pc.frames <= 240);
}

/* ---------- 2. a clamped beam with a tip load (2D frame) ---------- */
const T1x = 2 * PI * L * L / 3.5160152 * Math.sqrt(RHO * A / (E * I));
const st = FEM.solve(beam()), uSt = st.maxDisp;
{
  const r = FEM.timeRun(beam(), { how: 'sudden', zeta: 0 });
  ok('time run starts', r.ok, r.msg);
  close('first own period of the clamped beam', r.T1, T1x, 2e-5);
  close('the resting answer is the static one', r.still, uSt, 1e-6);
  const s = all(r);
  ok('the run finishes', r.done && !r.failed && s.step === r.steps);
  within('load put on at once, no damping: peak about twice the resting answer', s.peak / uSt, 1.93, 2.02);
  let first = 1; while (first < r.G.length - 1 && !(r.G[first] >= r.G[first - 1] && r.G[first] > r.G[first + 1])) first++;
  within('the first peak comes half an own period in', first * r.dt / r.T1, 0.42, 0.58);
  within('and is already close to twice the resting answer', r.G[first] / uSt, 1.9, 2.02);
  within('no damping is added by the method: late peaks as high as the first', maxOf(r.G, Math.floor(r.G.length * 0.75)) / s.peak, 0.985, 1.0001);
  ok('histories have one value a step', r.T.length === r.steps + 1 && r.G.length === r.steps + 1 && r.PY.length === r.steps + 1 && Math.abs(r.T[r.steps] - r.len) < 1e-9);
  // the kept states and the pictures drawn from them
  ok('kept states: the start and one every so many steps', s.frames === Math.floor(r.steps / r.every) + 1);
  const p0 = r.picture(0), pk = r.peakPicture();
  ok('the first picture is the structure at rest', p0.ok && p0.maxDisp === 0 && p0.t === 0);
  close('the peak picture shows the peak', pk.maxDisp, s.peak, 2e-3);
  ok('a picture can be drawn like a result', pk.elems.length > 0 && pk.elems[0].sm && pk.elems[0].fs && pk.reactions.length === 0);
  // at the peak the clamp moment is about twice the static one
  const m0 = Math.abs(st.elems.filter((e) => e.fs)[0].fs[0][2]), mp = Math.abs(pk.elems.filter((e) => e.fs)[0].fs[0][2]);
  within('bending moment at the clamp, peak against rest', mp / m0, 1.7, 2.2);
  r.free();
  // the same run in single steps gives the same numbers
  const a = FEM.timeRun(beam(), { how: 'sudden', zeta: 0 }), b = FEM.timeRun(beam(), { how: 'sudden', zeta: 0 });
  while (!a.done) a.go(1); while (!b.done) b.go(1000);
  ok('step by step equals all at once', a.state().peak === b.state().peak && a.G[57] === b.G[57]);
  a.free(); b.free();
  const p = FEM.timeRun(beam(), { how: 'sudden', zeta: 0, planOnly: true });
  ok('the plan alone gives the same period and steps', p.ok && Math.abs(p.T1 - r.T1) < 1e-12 && p.steps === r.steps && p.dt === r.dt && p.go === undefined);
}
{
  // damping: the first overshoot of one mass and spring is exp(-zeta pi / sqrt(1 - zeta²)); the beam is close to it
  const z = 0.05, r = FEM.timeRun(beam(), { how: 'sudden', zeta: z }), s = all(r);
  within('5 % damping: first overshoot', s.peak / uSt - 1, Math.exp(-z * PI / Math.sqrt(1 - z * z)) - 0.04, Math.exp(-z * PI / Math.sqrt(1 - z * z)) + 0.03);
  r.free();
  const h = FEM.timeRun(beam(), { how: 'sudden', zeta: 0.3, len: 12 * T1x }), sh = all(h);
  close('heavy damping: it settles on the resting answer', h.G[h.G.length - 1], uSt, 2e-3);
  ok('heavy damping: little overshoot', sh.peak / uSt < 1.45);
  h.free();
}
{
  // load already resting on the structure: nothing moves
  const r = FEM.timeRun(beam(), { how: 'steady', zeta: 0 }), s = all(r);
  close('a load that was always there: the structure stays at its resting answer', s.peak, uSt, 1e-9);
  ok('and never leaves it', Math.abs(maxOf(r.G) - Math.min.apply(null, r.G)) < 1e-9 * uSt);
  r.free();
}
{
  // a load that rises over tr and stays: peak = 1 + |sin(pi tr/T)| / (pi tr/T) for one mass and spring
  const half = FEM.timeRun(beam(), { how: 'ramp', p: T1x / 2, zeta: 0 }), sh = all(half);
  within('rising over half a period: peak 1.64 times the resting answer', sh.peak / uSt, 1.60, 1.66);
  half.free();
  const full = FEM.timeRun(beam(), { how: 'ramp', p: T1x, zeta: 0 }), sf = all(full);
  within('rising over one whole period: next to no overshoot', sf.peak / uSt, 0.99, 1.03);
  full.free();
  const slow = FEM.timeRun(beam(), { how: 'ramp', p: 25 * T1x, zeta: 0 }), ss = all(slow);
  within('rising slowly: the resting answer', ss.peak / uSt, 0.995, 1.03);
  slow.free();
  // a half sine pulse of length td no longer than T/2: peak = 4 (td/T) cos(pi td/T) / (1 - 4 (td/T)²), which is pi/2 at td = T/2 (Chopra 4.8)
  const pu = FEM.timeRun(beam(), { how: 'pulse', p: T1x / 2, zeta: 0 }), sp = all(pu);
  within('a half sine pulse half a period long: peak pi/2 = 1.57', sp.peak / uSt, 1.52, 1.62);
  pu.free();
  const pq = FEM.timeRun(beam(), { how: 'pulse', p: T1x / 4, zeta: 0 }), sq = all(pq);
  within('a half sine pulse a quarter period long: peak 0.94', sq.peak / uSt, 0.89, 0.97);
  pq.free();
}
{
  // a swinging load at half the own frequency, 5 % damping: steady size 1 / sqrt((1 - r²)² + (2 zeta r)²) = 1.330 on the first mode
  const z = 0.05, r = FEM.timeRun(beam(), { how: 'harmonic', p: 2 * T1x, zeta: z, len: 60 * T1x }), s = all(r);
  const late = maxOf(r.G, Math.floor(r.G.length * 0.85)), want = 1 / Math.sqrt((1 - 0.25) ** 2 + (2 * z * 0.5) ** 2);
  within('swinging load below resonance: steady size', late / uSt, want - 0.03, want + 0.02);
  r.free();
  // at resonance the steady size is 1 / (2 zeta) on the first mode, which carries 97 % of the tip movement
  const rr = FEM.timeRun(beam(), { how: 'harmonic', p: T1x * 1.00205, zeta: z, len: 60 * T1x }), sr = all(rr);   // the method lengthens the period by (w dt)²/12
  within('swinging load at resonance: about 1 / (2 zeta) = 10', maxOf(rr.G, Math.floor(rr.G.length * 0.85)) / uSt, 9.0, 10.2);
  rr.free();
}
{
  const bad = FEM.timeRun(beam({ ploads: [] }), {});
  ok('no load, no run', !bad.ok && bad.error === 'noload');
  ok('no support, no run', !FEM.timeRun(beam({ supports: [] }), {}).ok);
  ok('no density, no run', !FEM.timeRun(beam({ rho: 0 }), {}).ok);
}

/* ---------- 3. a pile in waves (2D frame with water) ---------- */
{
  const Ap = 765.8e-4, Ip = 910600e-8;
  const sea = (o) => Object.assign({ on: true, swl: 20, bed: 0, H: 4, T: 8, cur: 0, dir: 1, x0: 0, stretch: true, D: 1, mg: 0, CD: 0.65, CM: 1.6, rho: 1025 }, o);
  const pile = (top, s) => ({ prims: [line(1, [0, 0], [0, top])], supports: [{ x: 0, y: 0, type: 'clamp' }], ploads: [], dloads: [], E, A: Ap, I: Ip, rho: RHO, sea: s });
  const stat = FEM.solve(pile(30, sea({})));
  const r = FEM.timeRun(pile(30, sea({})), {}), s = all(r);
  ok('wave run starts by itself as a passing wave', r.ok && r.wave && r.how === 'steady' && r.Tw === 8);
  close('six wave periods are followed', r.len, 48, 1e-9);
  close('the resting answer is the static one at the worst instant (the wave is kept as a mean and six harmonics)', r.still, stat.maxDisp, 5e-3);
  // the pile's own period (1 s) is far below the wave's (8 s): it follows the wave almost statically
  within('a stiff pile follows the wave: peak close to the static worst instant', s.peak / stat.maxDisp, 0.97, 1.08);
  within('the wave is eased in: nothing much in the first tenth of a period', r.G[Math.round(0.8 / r.dt)] / stat.maxDisp, 0, 0.12);
  const lastPer = maxOf(r.G, r.G.length - Math.round(8 / r.dt)), prevPer = maxOf(r.G.slice(0, r.G.length - Math.round(8 / r.dt)), r.G.length - Math.round(16 / r.dt));
  close('the response repeats from one wave to the next', lastPer, prevPer, 0.02);
  const pic = r.picture(40);
  ok('pictures carry the instant of the wave', pic.seaTau > 0 && pic.seaAmp === 1 && Math.abs(pic.seaTau - 2 * PI * pic.t / 8) < 1e-12);
  r.free();
  // the water that moves along makes the pile slower: under water all the way, the period grows by sqrt(1 + added/own mass)
  const wet = FEM.timeRun(pile(30, sea({ swl: 40 })), { planOnly: true }), dry = FEM.timeRun(pile(30, sea({ swl: 40, mass: false })), { planOnly: true });
  close('added mass lengthens the own period by sqrt(1 + (CM - 1) rho pi D²/4 / (rho_s A))', wet.T1 / dry.T1, Math.sqrt(1 + 0.6 * 1025 * PI / 4 / (RHO * Ap)), 1e-6);
  const part = FEM.timeRun(pile(30, sea({})), { planOnly: true }), none = FEM.timeRun(pile(30, sea({ mass: false })), { planOnly: true });
  ok('partly under water: a little slower', part.T1 > none.T1 && part.T1 < wet.T1 * 1.0001);
  // a slender pile near resonance with the wave answers far more than statically
  const soft = pile(30, sea({ T: 8, H: 2 })); soft.I = Ip / 60; soft.A = Ap;
  const pr = FEM.timeRun(soft, { planOnly: true }), stS = FEM.solve(soft), rs = FEM.timeRun(soft, { zeta: 0.02, len: 120 }), ssoft = all(rs);
  ok('a soft pile has its own period near the wave period', pr.T1 > 6 && pr.T1 < 10, 'T1 ' + pr.T1);
  ok('and swings much further than the static answer', ssoft.peak / stS.maxDisp > 2.5, 'ratio ' + ssoft.peak / stS.maxDisp);
  rs.free();
  // a drawn load stays on while the wave passes
  const both = pile(30, sea({})); both.ploads = [{ x: 0, y: 30, fx: 5, fy: 0, m: 0 }];
  const rb = FEM.timeRun(both, {}), dOnly = FEM.solve(Object.assign(pile(30, null), { ploads: both.ploads }));
  close('a drawn load is there from the start', rb.G[0], dOnly.maxDisp, 1e-6);
  rb.free();
  // current alone: no wave to pass, the push is eased in and stays
  const cur = FEM.timeRun(pile(30, sea({ H: 0, cur: 1 })), {}), sc = all(cur), stc = FEM.solve(pile(30, sea({ H: 0, cur: 1 })));
  ok('current alone runs', cur.ok && cur.Tw === 0);
  within('and ends near its static answer', cur.G[cur.G.length - 1] / stc.maxDisp, 0.9, 1.1);
  cur.free();
}

/* ---------- 4. plates, shells and solids ---------- */
const steel = { E: 210e9, nu: 0.3, t: 0.01, rho: 7850 };
function plate(nd) {
  const Xs = [], conn = [], id = (i, j) => j * (nd + 1) + i;
  for (let j = 0; j <= nd; j++) for (let i = 0; i <= nd; i++) Xs.push(2 * i / nd, 2 * j / nd, 0);
  for (let j = 0; j < nd; j++) for (let i = 0; i < nd; i++) conn.push(id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1));
  const nn = Xs.length / 3, fix = new Uint8Array(nn * 6), f = new Float64Array(nn * 6);
  for (let q = 0; q < nn; q++) { const x = Xs[3 * q], y = Xs[3 * q + 1]; if (x === 0 || y === 0 || Math.abs(y - 2) < 1e-12 || Math.abs(x - 2) < 1e-12) fix.fill(1, 6 * q, 6 * q + 6); else f[6 * q + 2] = -100; }
  return { m: { kind: 'shell', X: Float64Array.from(Xs), conn: Int32Array.from(conn), emat: new Uint8Array(conn.length / 4), mat: [steel] }, fix, f };
}
function cube(nd) {
  const Xs = [], conn = [], id = (i, j, k) => (k * (nd + 1) + j) * (nd + 1) + i;
  for (let k = 0; k <= nd; k++) for (let j = 0; j <= nd; j++) for (let i = 0; i <= nd; i++) Xs.push(i / nd, j / nd, k / nd);
  for (let k = 0; k < nd; k++) for (let j = 0; j < nd; j++) for (let i = 0; i < nd; i++) conn.push(id(i, j, k), id(i + 1, j, k), id(i + 1, j + 1, k), id(i, j + 1, k), id(i, j, k + 1), id(i + 1, j, k + 1), id(i + 1, j + 1, k + 1), id(i, j + 1, k + 1));
  const nn = Xs.length / 3, fix = new Uint8Array(nn * 3), f = new Float64Array(nn * 3);
  for (let q = 0; q < nn; q++) { if (Xs[3 * q + 2] === 0) fix.fill(1, 3 * q, 3 * q + 3); if (Math.abs(Xs[3 * q + 2] - 1) < 1e-12) f[3 * q] = 1e3; }
  return { m: { kind: 'solid', X: Float64Array.from(Xs), conn: Int32Array.from(conn), emat: new Uint8Array(conn.length / 8), mat: [steel] }, fix, f };
}
{
  const c = plate(12), stp = FS.solve(c.m, c.fix, c.f);
  ok('plate: static answer', stp.ok);
  const r = DYN.m3s(FS, c.m, c.fix, c.f, { U: stp.U, zeta: 0 });
  ok('plate: time run starts', r.ok && r.solver === 'profile', r.msg || r.solver);
  // a clamped square steel plate, 2 m by 10 mm: first frequency 35.99 / (2 pi a²) sqrt(D / (rho t)) (Leissa, Vibration of Plates)
  const Dp = steel.E * steel.t ** 3 / (12 * (1 - steel.nu ** 2)), f1 = 35.99 / (2 * PI * 4) * Math.sqrt(Dp / (steel.rho * steel.t));
  within('plate: the estimate of the first period is close to theory and not longer', r.T1 * f1, 0.90, 1.0);
  const s = all(r);
  within('plate: load put on at once, peak about twice the resting answer', s.peak / r.still, 1.9, 2.15);
  ok('plate: the first kept state is the start', r.frame(0).every((v) => v === 0) && s.frames === Math.floor(r.steps / r.every) + 1);
  const pk = r.peak();
  close('plate: the largest movement of any point over the run is the peak', maxOf(pk.env), s.peak, 1e-6);
  let mu = 0; for (let i = 0; i < pk.u.length / 6; i++) mu = Math.max(mu, Math.hypot(pk.u[6 * i], pk.u[6 * i + 1], pk.u[6 * i + 2]));
  close('plate: the state kept at the peak has the peak movement', mu, s.peak, 1e-12);
  ok('plate: held unknowns stay still', c.fix.every((fx, i) => !fx || pk.u[i] === 0));
  const peak0 = s.peak; r.free();
  ['sparse', 'cg', 'mixed'].forEach((mth) => {
    const q = DYN.m3s(FS, c.m, c.fix, c.f, { U: stp.U, zeta: 0, method: mth });
    ok('plate: solver ' + mth + ' is taken', q.ok && q.solver === mth, q.msg || q.solver);
    const sq = all(q);
    close('plate: solver ' + mth + ' gives the same peak', sq.peak, peak0, mth === 'sparse' ? 1e-9 : 2e-6);
    q.free();
  });
  const h = DYN.m3s(FS, c.m, c.fix, c.f, { U: stp.U, zeta: 0.4, len: 0.6 }), sh = all(h), uh = h.state().u;
  let worst = 0, big = 0; for (let i = 0; i < uh.length; i++) { worst = Math.max(worst, Math.abs(uh[i] - stp.U[i])); big = Math.max(big, Math.abs(stp.U[i])); }
  ok('plate: with heavy damping every unknown settles on the static answer', worst < 2e-3 * big, (worst / big).toExponential(2));
  h.free();
  const slow = DYN.m3s(FS, c.m, c.fix, c.f, { U: stp.U, zeta: 0, how: 'ramp', p: 0.8 }), ssl = all(slow);
  within('plate: a load that rises slowly gives the resting answer', ssl.peak / slow.still, 0.995, 1.04);
  slow.free();
  const pl = DYN.m3s(FS, c.m, c.fix, c.f, { U: stp.U, planOnly: true });
  ok('plate: the plan alone', pl.ok && pl.steps === 100 && pl.go === undefined && pl.n === 6 * 11 * 11);
  const nol = DYN.m3s(FS, c.m, c.fix, new Float64Array(c.f.length), { U: new Float64Array(c.f.length) });
  ok('plate: no load, no run', !nol.ok && nol.error === 'noload');
}
{
  const c = cube(6), stc = FS.solve(c.m, c.fix, c.f), r = DYN.m3s(FS, c.m, c.fix, c.f, { U: stc.U, zeta: 0 }), s = all(r);
  ok('solid block: time run', r.ok && r.done && !r.failed, r.solver);
  within('solid block: load put on at once, peak near twice the resting answer', s.peak / r.still, 1.7, 2.1);
  const pk = s.peak; r.free();
  const q = DYN.m3s(FS, c.m, c.fix, c.f, { U: stc.U, zeta: 0, method: 'cg' }), sq = all(q);
  ok('solid block: conjugate gradients', q.ok && q.solver === 'cg' && sq.iterations > 0);
  close('solid block: both solvers agree', sq.peak, pk, 2e-6);
  q.free();
}
{
  // a state from a run shown with all its stresses: the static answer put through the same path gives the static result back
  const ex = X.build('plate', 0), cfg = X.defaults(ex), base = X.run(ex, cfg);
  ok('example plate solves', base.ok);
  const same = X.state(ex, cfg, base, base.U);
  close('state: same largest stress', same.maxVm, base.maxVm, 1e-12); close('state: same largest movement', same.maxU, base.maxU, 1e-12);
  let dr = 0, br = 0; for (let i = 0; i < base.R.length; i++) { dr = Math.max(dr, Math.abs(same.R[i] - base.R[i])); br = Math.max(br, Math.abs(base.R[i])); }
  ok('state: same support forces', dr < 1e-8 * br, (dr / br).toExponential(2));
  const half = X.state(ex, cfg, base, base.U.map((v) => v / 2));
  close('state: half the movement, half the stress', half.maxVm, base.maxVm / 2, 1e-9);
  ok('state: the resting result is left as it was', base.maxU === same.maxU && half.maxU !== base.maxU && half.checks.length === 0);
  const r = DYN.m3s(FS, ex.model, base.fix, base.F, { U: base.U, zeta: 0 }), s = all(r);
  within('example plate: load put on at once', s.peak / base.maxU, 1.85, 2.15);
  r.free();
}

/* ---------- 5. the same run streamed to another thread, and its other end on the page ---------- */
{
  const c = plate(12), stp = FS.solve(c.m, c.fix, c.f);
  const here = DYN.m3s(FS, c.m, c.fix, c.f, { U: stp.U, zeta: 0.02 }), sh = all(here);
  const pl = DYN.m3s(FS, c.m, c.fix, c.f, { U: stp.U, zeta: 0.02, planOnly: true });
  ok('the plan carries what the far end needs', pl.every === here.every && pl.zeta === 0.02 && pl.node === here.node && pl.steps === here.steps);
  const far = DYN.remote(pl), msgs = [];
  let handed = 0, order = true, lastFrame = -1;
  const end = DYN.m3sStream(FS, c.m, c.fix, c.f, { U: stp.U, zeta: 0.02 }, (m, tr) => {
    msgs.push(m); if (tr) handed += tr.length;
    if (m.frame !== undefined) { if (m.frame !== lastFrame + 1 || m.step !== m.frame * pl.every) order = false; lastFrame = m.frame; }
    far.feed(m);
  });
  ok('streamed run ends well', end.ok && !far.done);
  ok('it begins by naming its solver', !!msgs[0].begin && msgs[0].begin.solver === here.solver && msgs[0].begin.bytes > 0);
  ok('every kept state comes once, in order, at its step', order && lastFrame + 1 === sh.frames && end.frames === sh.frames, lastFrame + 1 + ' of ' + sh.frames);
  ok('each state is handed over, not copied', handed === sh.frames && msgs.filter((m) => m.u).every((m) => m.u instanceof Float32Array));
  far.end(end);
  const sf = far.state();
  ok('the far end reads like a run made here', far.done && far.far && sf.peak === sh.peak && sf.peakStep === sh.peakStep && sf.frames === sh.frames && far.solver === here.solver && far.step() === here.steps);
  ok('same history', far.G.length === here.G.length && far.G.every((v, i) => v === here.G[i]) && far.T.length === here.T.length);
  let same = true; for (const fi of [0, 1, 17, sh.frames - 1]) { const a = far.frame(fi), b = here.frame(fi); for (let i = 0; i < b.length; i++) if (a[i] !== Math.fround(b[i])) same = false; }
  ok('same kept states', same);
  const pa = far.peak(), pb = here.peak();
  ok('same peak state', pa.u.length === pb.u.length && pa.u.every((v, i) => v === pb.u[i]) && pa.env.length === pb.env.length);
  far.free(); here.free();
  ok('freed', far.frame(0) === undefined);
  const bad = DYN.m3sStream(FS, c.m, c.fix, new Float64Array(c.f.length), { U: new Float64Array(c.f.length) }, () => { throw new Error('no message expected'); });
  ok('streamed run without load says so', !bad.ok && bad.error === 'noload');
  const q = cube(5), stq = FS.solve(q.m, q.fix, q.f), e2 = DYN.m3sStream(FS, q.m, q.fix, q.f, { U: stq.U, zeta: 0, method: 'cg' }, () => {});
  const h2 = DYN.m3s(FS, q.m, q.fix, q.f, { U: stq.U, zeta: 0, method: 'cg' }), s2 = all(h2);
  ok('streamed run on a solid with conjugate gradients', e2.ok && e2.solver === 'cg' && e2.peak === s2.peak && e2.iterations === s2.iterations);
  h2.free();
}

console.log(fails ? `\n${fails} of ${n} FAILED` : `\nall ${n} passed`);
process.exit(fails ? 1 : 0);
