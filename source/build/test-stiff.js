// Checks what the inside of the 3D Floater needs from the solver: stiffeners as beams whose axis is held off their plate by rigid
// arms (the offset), the T and flat-bar sections of its stiffeners and face plates, plates of three corners (a quad whose last
// corner repeats), the weight and mass of offset beams, the cheap signature of a model with many parts, and how they are drawn.
'use strict';
const F = require('../src/core3s.js'), B = require('../src/core3d.js'), I = require('../src/inside3s.js');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
function near(a, b, rel, name) { ok(Math.abs(a - b) <= rel * Math.abs(b) + 1e-14, name, 'got ' + a + ' want ' + b); }
const E = 200e9, NU = 0.3, G = E / (2 * (1 + NU)), RHO = 7850;

// ---------- 1. sections: the app's axes (z along the web) against sheet 7 (y along the web) ----------
{
  const t = B.tee(0.3, 0.012, 0.1, 0.016), s = I.PROPS.stiff_T, f = B.flat(0.3, 0.02), q = I.PROPS.face_plate, p = B.tube(0.91, 0.02), r = I.PROPS.strut_pipe;
  ok(t.kind === 'T' && Math.abs(t.A - s.A) < 1e-15 && Math.abs(t.yc - s.yc) < 1e-15, 'T: area and centroid as on sheet 7');
  ok(Math.abs(t.Iy - s.Iz) < 1e-18 && Math.abs(t.Iz - s.Iy) < 1e-18 && Math.abs(t.J - s.J) < 1e-18, 'T: bending in the web\'s plane is the app\'s Iy, sideways its Iz, and J');
  ok(Math.abs(t.Asz - s.Asy) < 1e-15 && Math.abs(t.Asy - s.Asz) < 1e-15, 'T: the web\'s shear area along the web');
  ok(f.kind === 'flat' && Math.abs(f.Iy - q.Iz) < 1e-18 && Math.abs(f.Iz - q.Iy) < 1e-18 && Math.abs(f.J - q.J) < 1e-18 && Math.abs(f.yc - q.yc) < 1e-15, 'flat bar: as on sheet 7, turned the same way');
  ok(Math.abs(p.A - r.A) < 1e-15 && Math.abs(p.Iy - r.Iz) < 1e-17 && Math.abs(p.J - r.J) < 1e-17, 'strut pipe: as on sheet 7');
}

// ---------- 2. a beam whose axis is held off its nodes ----------
function row(p, q, n) { const X = new Float64Array(3 * (n + 1)); for (let i = 0; i <= n; i++) for (let d = 0; d < 3; d++) X[3 * i + d] = p[d] + (q[d] - p[d]) * i / n; return X; }
function hold(fix, node) { for (let d = 0; d < 6; d++) fix[6 * node + d] = 1; }
{
  const L = 6, n = 6, e = 0.25, sec = B.tube(0.2, 0.01), P = 2e4, X = row([0, 0, 0], [L, 0, 0], n), lines = [];
  for (let i = 0; i < n; i++) lines.push({ kind: 'beam', a: i, b: i + 1, sec: sec, E: E, nu: NU, rho: RHO, off: [0, 0, e] });
  const m = { kind: 'shell', X: X, conn: new Int32Array(0), mat: [{ E: E, nu: NU, t: 0.01, rho: RHO }], lines: lines };
  const fix = new Uint8Array(6 * (n + 1)); hold(fix, 0);
  const f = new Float64Array(6 * (n + 1)); f[6 * n] = P;   // a pull on the tip node, which sits e under the axis
  const r = F.solve(m, fix, f);
  ok(r.ok, 'offset beam: the run goes through', r.error);
  near(r.U[6 * n], P * L / (E * sec.A) + P * e * e * L / (E * sec.Iy), 1e-9, 'offset beam: a pull below the axis stretches it and bends it: the node moves by P L / EA + P e2 L / EI');
  near(Math.abs(r.U[6 * n + 2]), P * e * L * L / (2 * E * sec.Iy), 1e-9, 'offset beam: and lifts the tip by P e L2 / 2EI');
  const lf = F.lineForces(m, r.U);
  near(Math.abs(lf[0].f[4]), P * e, 1e-9, 'offset beam: the beam carries the moment P e about its own axis');
  ok(F.lineFault(m, Object.assign({}, lines[0], { off: [0, 1] })) !== null && F.lineFault(m, lines[0]) === null, 'offset beam: an offset is three numbers');
  /* its weight hangs on the arms: with gravity along y the weight of a beam set off along z turns the nodes about x */
  const w = new Float64Array(6 * (n + 1)), mass = F.weight(m, [0, -9.81, 0], w);
  let fy = 0, mx = 0; for (let i = 0; i <= n; i++) { fy += w[6 * i + 1]; mx += w[6 * i + 3] - X[3 * i + 2] * w[6 * i + 1] + X[3 * i + 1] * w[6 * i + 2]; }
  near(mass, RHO * sec.A * L, 1e-12, 'offset beam: its weight counts its mass');
  near(mx, -e * fy, 1e-9, 'offset beam: its weight acts on its axis, e off the nodes');
}

// ---------- 3. a stiffened plate strip held at one end: the stiffener's offset against beam theory ----------
function strip(opt) {
  const L = 8, b = 0.8, t = 0.028, nx = opt.nx || 40, ny = 2, X = [], conn = [];
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) X.push(L * i / nx, -b / 2 + b * j / ny, 0);
  const id = (i, j) => j * (nx + 1) + i;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const a = id(i, j), c = id(i + 1, j), d = id(i + 1, j + 1), e = id(i, j + 1);
    if (opt.tri) conn.push(a, c, d, d, a, d, e, e); else conn.push(a, c, d, e);
  }
  const sec = B.tee(0.3, 0.012, 0.1, 0.016), lines = [];
  if (opt.stiff) for (let i = 0; i < nx; i++) lines.push({ kind: 'beam', a: id(i, 1), b: id(i + 1, 1), sec: sec, E: E, nu: NU, rho: RHO, up: [0, 0, 1], off: opt.noOff ? undefined : [0, 0, t / 2 + sec.yc] });
  const m = { kind: 'shell', X: Float64Array.from(X), conn: Int32Array.from(conn), emat: new Uint8Array(conn.length / 4), mat: [{ E: E, nu: NU, t: t, rho: RHO }], lines: lines };
  const fix = new Uint8Array(X.length * 2); for (let j = 0; j <= ny; j++) hold(fix, id(0, j));
  return { m: m, fix: fix, L: L, b: b, t: t, nx: nx, ny: ny, id: id, sec: sec };
}
function tipLoad(s, P, dir) { const f = new Float64Array(s.m.X.length * 2); for (let j = 0; j <= s.ny; j++) f[6 * s.id(s.nx, j) + dir] += P / (s.ny + 1); return f; }
function tipMove(s, r, dir) { let w = 0; for (let j = 0; j <= s.ny; j++) w += r.U[6 * s.id(s.nx, j) + dir] / (s.ny + 1); return w; }
{
  const s = strip({ stiff: true }), P = -1e4, sec = s.sec, Ap = s.b * s.t, As = sec.A, e = s.t / 2 + sec.yc;
  const zbar = As * e / (Ap + As), Ic = s.b * s.t * s.t * s.t / 12 + Ap * zbar * zbar + sec.Iy + As * (e - zbar) * (e - zbar);
  const want = P * s.L * s.L * s.L / (3 * E * Ic) + P * s.L / (G * sec.Asz);
  const r = F.solve(s.m, s.fix, tipLoad(s, P, 2));
  ok(r.ok, 'stiffened strip: the run goes through', r.error);
  near(tipMove(s, r, 2), want, 0.02, 'stiffened strip: the tip drops as the composite beam (plate + T at its offset) does, within 2 %');
  const s0 = strip({ stiff: true, noOff: true }), r0 = F.solve(s0.m, s0.fix, tipLoad(s0, P, 2)), w0 = tipMove(s0, r0, 2);
  ok(Math.abs(w0) > 3.5 * Math.abs(tipMove(s, r, 2)), 'stiffened strip: without its offset the same stiffener is over three times softer', w0 / tipMove(s, r, 2));
  /* the first bending mode against the composite beam: (1.8751^2 / 2 pi) sqrt(E Ic / m L^4) */
  const md = F.modes(s.m, s.fix, 3);
  ok(md.ok, 'stiffened strip: its modes run', md.error);
  const mL = RHO * (Ap + As), f1 = 1.8751 * 1.8751 / (2 * Math.PI) * Math.sqrt(E * Ic / (mL * Math.pow(s.L, 4)));
  const fz = md.ok ? md.modes.map((q) => q.f).filter((fq) => Math.abs(fq - f1) / f1 < 0.05) : [];
  ok(fz.length >= 1, 'stiffened strip: one of its first modes is the composite beam\'s first bending, within 5 %', md.ok ? md.modes.map((q) => q.f.toFixed(3)).join(' ') + ' want ' + f1.toFixed(3) : '');
  /* the mass of the offset stiffener is where it is: total mass, and its centre up the web */
  const w = new Float64Array(s.m.X.length * 2), mass = F.weight(s.m, [0, -9.81, 0], w);
  near(mass, RHO * (Ap + As) * s.L, 1e-12, 'stiffened strip: weight counts the plate and the stiffener');
  let fy = 0, mx = 0; for (let i = 0; i < s.m.X.length / 3; i++) { fy += w[6 * i + 1]; mx += w[6 * i + 3] - s.m.X[3 * i + 2] * w[6 * i + 1]; }
  near(-mx / fy, As * e / (Ap + As), 1e-9, 'stiffened strip: the weight acts at the centre of mass, up the web');
  /* the drawing: a T is its web and its flange, at its offset */
  const sk = F.partSkin(s.m, 0.01);
  ok(sk.quad.length / 4 === 2 * s.nx, 'drawing: two strips a T beam', sk.quad.length / 4);
  let zmin = Infinity, zmax = -Infinity; for (let v = 0; v < sk.nv; v++) { zmin = Math.min(zmin, sk.V[3 * v + 2]); zmax = Math.max(zmax, sk.V[3 * v + 2]); }
  near(zmin, s.t / 2, 1e-6, 'drawing: the web starts on the plate\'s face');
  near(zmax, s.t / 2 + sec.hw + sec.tf / 2, 1e-6, 'drawing: the flange sits on the web');
  const st = F.skinStress(s.m, sk, r.U, 'vm');
  ok(Array.from(st.v).every((v) => isFinite(v)) && st.top > 0, 'drawing: every point of a T has a stress');
  const sx = F.skinStress(s.m, sk, r.U, 'xx'), root = []; for (let v = 0; v < sk.nv; v++) if (s.m.X[3 * sk.node[v]] === 0) root.push([sk.wz[v], sx.v[v]]);
  root.sort((a, b) => a[0] - b[0]);
  ok(root.length && root[0][1] < 0 && root[root.length - 1][1] > 0, 'drawing: at the held end the flange pulls and the web\'s foot pushes (the tip load is down)', JSON.stringify(root));
}

// ---------- 4. plates of three corners: a quad whose last corner repeats ----------
{
  const P = -2e3, sq = strip({}), tr = strip({ tri: true });
  const rq = F.solve(sq.m, sq.fix, tipLoad(sq, P, 2)), rt = F.solve(tr.m, tr.fix, tipLoad(tr, P, 2));
  ok(rq.ok && rt.ok, 'three corners: a strip of them solves', rt.error);
  const I0 = sq.b * sq.t * sq.t * sq.t / 12, beam = P * sq.L * sq.L * sq.L / (3 * E * I0);
  const wq = tipMove(sq, rq, 2), wt = tipMove(tr, rt, 2);
  console.log('  plate strip bending: quads ' + (wq / beam).toFixed(4) + ', three-corner plates ' + (wt / beam).toFixed(4) + ' of the beam answer');
  near(wq, beam, 0.03, 'four corners: bending of the strip within 3 % of beam theory');
  near(wt, beam, 0.10, 'three corners: bending of the strip within 10 % of beam theory');
  const rq2 = F.solve(sq.m, sq.fix, tipLoad(sq, P, 1)), rt2 = F.solve(tr.m, tr.fix, tipLoad(tr, P, 1)), Iin = sq.t * sq.b * sq.b * sq.b / 12;
  const inPlane = P * sq.L * sq.L * sq.L / (3 * E * Iin) + P * sq.L / (G * sq.b * sq.t * 5 / 6);
  console.log('  plate strip in its plane: quads ' + (tipMove(sq, rq2, 1) / inPlane).toFixed(4) + ', three-corner plates ' + (tipMove(tr, rt2, 1) / inPlane).toFixed(4) + ' of the beam answer');
  near(tipMove(sq, rq2, 1), inPlane, 0.05, 'four corners: bending in the plane within 5 %');
  ok(Math.abs(tipMove(tr, rt2, 1) / inPlane) > 0.25, 'three corners: bending in the plane stiffer, as constant-strain triangles are (the mesher keeps them few)', tipMove(tr, rt2, 1) / inPlane);
  const w = new Float64Array(tr.m.X.length * 2);
  near(F.weight(tr.m, [0, 0, -9.81], w), RHO * tr.b * tr.t * tr.L, 1e-12, 'three corners: their mass is the plate\'s');
  const md = F.modes(tr.m, tr.fix, 2); ok(md.ok && md.modes.every((q) => q.f > 0 && isFinite(q.f)), 'three corners: their modes run');
}

// ---------- 5. free in the air: six modes that do not bend ----------
{
  const s = strip({ stiff: true, nx: 16 }), md = F.modes(s.m, new Uint8Array(s.fix.length), 8);
  ok(md.ok, 'free stiffened strip: its modes run', md.error);
  if (md.ok) {
    const fr = md.modes.map((q) => q.f), firstBend = fr[6];
    ok(fr.slice(0, 6).every((f) => f < 1e-3 * firstBend), 'free stiffened strip: six rigid modes before the first that bends', fr.map((f) => f.toExponential(2)).join(' '));
  }
}

// ---------- 6. offsets that cannot be right, and the stress at the top of a web ----------
{
  const X = row([0, 0, 0], [2, 0, 0], 1), sec = B.tee(0.3, 0.012, 0.1, 0.016), m = { kind: 'shell', X: X, conn: new Int32Array(0), mat: [{ E: E, nu: NU, t: 0.01, rho: RHO }], lines: [] };
  const good = { kind: 'beam', a: 0, b: 1, sec: sec, E: E, nu: NU, up: [0, 0, 1], off: [0, 0, 0.21] };
  ok(F.lineFault(m, good) === null, 'a T set off along its up is fine');
  ok(F.lineFault(m, Object.assign({}, good, { off: [0, 0, -0.21] })) !== null, 'a T set off against its up is refused: it would be drawn off its plate');
  ok(F.lineFault(m, Object.assign({}, good, { up: [0, 0, -1], off: [0, 0, -0.21] })) === null, 'a T hanging down, set off downwards, is fine');
  ok(F.lineFault(m, { kind: 'link', a: 0, b: 1, off: [0, 0, 1] }) !== null && F.lineFault(m, { kind: 'spring', a: 0, b: 1, k: 1, off: [0, 0, 1] }) !== null, 'only a beam takes an offset');
  const top = B.wallStress(sec, { N: 0, Vy: 0, Vz: 1000, T: 0, My: 0, Mz: 0 }, 0, Math.fround(sec.hw - sec.yc));
  near(top[1], 1000 / sec.Asz, 1e-9, 'the top of the web (as the drawing stores it) carries the web\'s shear');
  const fl = B.wallStress(sec, { N: 0, Vy: 1000, Vz: 0, T: 0, My: 0, Mz: 0 }, Math.fround(sec.bf / 2), Math.fround(sec.hw - sec.yc + sec.tf / 2));
  near(fl[1], 1000 / sec.Asy, 1e-9, 'the flange carries the sideways shear');
}

// ---------- 7. a model of many parts: the signature is quick, and sees a changed offset ----------
{
  const n = 20000, X = row([0, 0, 0], [n, 0, 0], n), sec = B.tee(0.3, 0.012, 0.1, 0.016), lines = [];
  for (let i = 0; i < n; i++) lines.push({ kind: 'beam', a: i, b: i + 1, sec: sec, E: E, nu: NU, rho: RHO, up: [0, 0, 1], off: [0, 0, 0.21] });
  const m = { kind: 'shell', X: X, conn: new Int32Array(0), mat: [{ E: E, nu: NU, t: 0.01, rho: RHO }], lines: lines };
  const t0 = Date.now(), s1 = F.signature(m), dt = Date.now() - t0;
  lines[n - 1].off = [0, 0, 0.22]; const s2 = F.signature(m);
  lines[n - 1].off = [0, 0, 0.21]; const s3 = F.signature(m);
  ok(s1 !== s2 && s1 === s3, 'signature: it changes with an offset and comes back with it');
  ok(dt < 400, 'signature of 20,000 beams in well under a second', dt + ' ms');
  ok(s1.length < 400, 'signature: short, not the parts written out', s1.length);
  /* the smallest change of a section is seen: sections are shared by many beams and their values are as small as 1e-7 */
  const fp = B.flat(0.3, 0.02), m2 = { kind: 'shell', X: row([0, 0, 0], [1, 0, 0], 1), conn: new Int32Array(0), mat: [{ E: E, nu: NU, t: 0.01, rho: RHO }], lines: [{ kind: 'beam', a: 0, b: 1, sec: fp, E: E, nu: NU, up: [0, 0, 1], off: [0, 0, 0.01] }] };
  const before = F.signature(m2); let seen = 0, tries = 0;
  ['Iy', 'Iz', 'J', 'A', 'Asy'].forEach((k) => { [1.001, 1 + 1e-9, 2].forEach((x) => { const v = fp[k]; fp[k] = v * x; tries++; if (F.signature(m2) !== before) seen++; fp[k] = v; }); });
  ok(seen === tries && F.signature(m2) === before, 'signature: sees a change of a section value as small as a part in a billion', seen + ' of ' + tries);
  m2.points = [{ n: 0, m: 1000 }]; const p1 = F.signature(m2); m2.points[0].m = 1000.000001; ok(F.signature(m2) !== p1, 'signature: sees a point mass changed by a milligram');
}

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
