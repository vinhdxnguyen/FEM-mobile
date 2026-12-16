// Checks the solver and shape fitting against textbook results.
const FEM = require('/home/user/fem/src/core.js');
let fails = 0, n = 0;
function ok(name, cond, extra) { n++; if (!cond) { fails++; console.log('FAIL', name, extra || ''); } else console.log('ok  ', name, extra || ''); }
function close(name, got, want, rel) { ok(name, Math.abs(got - want) <= (rel || 1e-3) * Math.abs(want) + 1e-12, `got ${got} want ${want}`); }

const E = 210e9, A = 28.5e-4, I = 1943e-8, EI = E * I;
const M = (o) => Object.assign({ prims: [], supports: [], ploads: [], dloads: [], E, A, I }, o);
const line = (id, a, b) => ({ id, kind: 'line', pts: [a, b], closed: false });

// 1. cantilever, tip load
{
  const r = FEM.solve(M({ prims: [line(1, [0, 0], [4, 0])], supports: [{ x: 0, y: 0, type: 'clamp' }], ploads: [{ x: 4, y: 0, fx: 0, fy: -10, m: 0 }] }));
  ok('cantilever solves', r.ok, JSON.stringify(r.msg));
  close('cantilever tip PL^3/3EI', r.maxDisp, 10e3 * 64 / (3 * EI));
  close('cantilever Ry', r.reactions[0].ry, 10);
  close('cantilever M', r.reactions[0].m, 40);
  ok('cantilever max at tip', Math.abs(r.maxAt[0] - 4) < 1e-9);
}
// 2. simply supported, UDL
{
  const r = FEM.solve(M({ prims: [line(1, [0, 0], [6, 0])], supports: [{ x: 0, y: 0, type: 'pin' }, { x: 6, y: 0, type: 'rollerY' }], dloads: [{ prim: 1, w: 5, dir: 'down' }] }));
  close('SS beam UDL 5wL^4/384EI', r.maxDisp, 5 * 5e3 * 1296 / (384 * EI));
  close('SS reaction', r.reactions[0].ry, 15);
  close('SS reaction 2', r.reactions[1].ry, 15);
  ok('SS max at midspan', Math.abs(r.maxAt[0] - 3) < 1e-9, r.maxAt);
}
// 3. fixed-fixed, central load (load point splits the member)
{
  const r = FEM.solve(M({ prims: [line(1, [0, 0], [5, 0])], supports: [{ x: 0, y: 0, type: 'clamp' }, { x: 5, y: 0, type: 'clamp' }], ploads: [{ x: 2.5, y: 0, fx: 0, fy: -20, m: 0 }] }));
  close('fixed-fixed PL^3/192EI', r.maxDisp, 20e3 * 125 / (192 * EI));
  close('fixed-fixed end moment PL/8', Math.abs(r.reactions[0].m), 20 * 5 / 8);
}
// 4. axial bar, inclined
{
  const c = Math.cos(0.7), s = Math.sin(0.7), L = 3;
  const r = FEM.solve(M({ prims: [line(1, [0, 0], [L * c, L * s])], supports: [{ x: 0, y: 0, type: 'clamp' }], ploads: [{ x: L * c, y: L * s, fx: 100 * c, fy: 100 * s, m: 0 }] }));
  close('axial PL/EA', r.maxDisp, 100e3 * L / (E * A));
}
// 5. inclined cantilever with transverse UDL (normal): wL^4/8EI
{
  const c = Math.cos(0.5), s = Math.sin(0.5), L = 3;
  const r = FEM.solve(M({ prims: [line(1, [0, 0], [L * c, L * s])], supports: [{ x: 0, y: 0, type: 'clamp' }], dloads: [{ prim: 1, w: 4, dir: 'normal' }] }));
  close('inclined cantilever normal UDL wL^4/8EI', r.maxDisp, 4e3 * 81 / (8 * EI), 2e-3);
  ok('normal load pushes to the left of drawing direction', r.maxVec[0] * (-s) + r.maxVec[1] * c > 0);
}
// 6. ring, diametral load: delta = (pi/4 - 2/pi) P R^3 / EI
{
  const R = 1.5, P = 20e3;
  const ring = { id: 1, kind: 'circle', pts: FEM.circlePts([0, 0], R, 64, -Math.PI / 2), closed: true };
  const r = FEM.solve(M({ prims: [ring], supports: [{ x: 0, y: -R, type: 'clamp' }], ploads: [{ x: 0, y: R, fx: 0, fy: -20, m: 0 }] }));
  ok('ring solves', r.ok, r.msg);
  const top = r.nodes.findIndex(nd => Math.abs(nd.x) < 1e-9 && Math.abs(nd.y - R) < 1e-9);
  close('ring diametral deflection', -r.U[3 * top + 1], (Math.PI / 4 - 2 / Math.PI) * P * R * R * R / EI, 1.5e-2);
  ok('ring nodes = 64', r.nNodes === 64, r.nNodes);
}
// 7. ring, internal pressure: radius grows by p R^2 / EA
{
  const R = 2, p = 50;
  const ring = { id: 1, kind: 'circle', pts: FEM.circlePts([0, 0], R, 64, 0), closed: true };
  const r = FEM.solve(M({ prims: [ring], supports: [{ x: 0, y: -R, type: 'pin' }, { x: 0, y: R, type: 'rollerX' }], dloads: [{ prim: 1, w: p, dir: 'normal' }] }));
  ok('pressure ring solves', r.ok, r.msg);
  const top = r.nodes.findIndex(nd => Math.abs(nd.x) < 1e-9 && Math.abs(nd.y - R) < 1e-9);
  close('ring pressure growth 2pR^2/EA', r.U[3 * top + 1], 2 * p * 1e3 * R * R / (E * A), 1e-2);
  ok('pressure ring reactions ~0', Math.abs(r.reactions[0].ry) < 1e-6 && Math.abs(r.reactions[0].rx) < 1e-6, JSON.stringify(r.reactions));
  // clockwise ring must still read "positive = outward"
  const cw = { id: 1, kind: 'circle', pts: FEM.circlePts([0, 0], R, 64, 0).reverse(), closed: true };
  const r2 = FEM.solve(M({ prims: [cw], supports: [{ x: 0, y: -R, type: 'pin' }, { x: 0, y: R, type: 'rollerX' }], dloads: [{ prim: 1, w: p, dir: 'normal' }] }));
  const top2 = r2.nodes.findIndex(nd => Math.abs(nd.x) < 1e-9 && Math.abs(nd.y - R) < 1e-9);
  close('clockwise ring also grows', r2.U[3 * top2 + 1], 2 * p * 1e3 * R * R / (E * A), 1e-2);
}
// 8. portal frame: equilibrium, crossing members share a node
{
  const prims = [line(1, [0, 0], [0, 3]), line(2, [0, 3], [5, 3]), line(3, [5, 3], [5, 0])];
  const r = FEM.solve(M({ prims, supports: [{ x: 0, y: 0, type: 'pin' }, { x: 5, y: 0, type: 'pin' }], ploads: [{ x: 0, y: 3, fx: 10, fy: 0, m: 0 }], dloads: [{ prim: 2, w: 5, dir: 'down' }] }));
  ok('portal solves', r.ok, r.msg);
  close('portal sum Fx', r.sums.rx, -10, 1e-6); close('portal sum Fy', r.sums.ry, 25, 1e-6);
  // moments about left base: R2y*5 - 10*3 - 25*2.5 = 0
  close('portal right vertical reaction', r.reactions[1].ry, (30 + 62.5) / 5, 1e-6);
}
// 9. two crossing lines connect at the crossing: X brace carries load through the joint
{
  const prims = [line(1, [0, 0], [4, 4]), line(2, [0, 4], [4, 0])];
  const r = FEM.solve(M({ prims, supports: [{ x: 0, y: 0, type: 'pin' }, { x: 4, y: 0, type: 'pin' }], ploads: [{ x: 0, y: 4, fx: 5, fy: 0, m: 0 }] }));
  ok('X brace solves (crossing makes a joint)', r.ok, r.msg);
  const mid = r.nodes.findIndex(nd => Math.abs(nd.x - 2) < 1e-9 && Math.abs(nd.y - 2) < 1e-9);
  ok('node at crossing', mid >= 0);
  close('X brace sum Fx', r.sums.rx, -5, 1e-6);
}
// 10. T junction by endpoint on a member
{
  const prims = [line(1, [0, 0], [6, 0]), line(2, [2, 0], [2, -3])];
  const r = FEM.solve(M({ prims, supports: [{ x: 0, y: 0, type: 'pin' }, { x: 6, y: 0, type: 'rollerY' }, { x: 2, y: -3, type: 'pin' }], dloads: [{ prim: 1, w: 3, dir: 'down' }] }));
  ok('T junction solves', r.ok, r.msg);
  close('T junction sum Fy', r.sums.ry, 18, 1e-6);
  ok('prop carries load', r.reactions[2].ry > 5, r.reactions[2].ry);
}
// 11. unstable cases
{
  let r = FEM.solve(M({ prims: [line(1, [0, 0], [4, 0])], supports: [{ x: 0, y: 0, type: 'pin' }], ploads: [{ x: 4, y: 0, fx: 0, fy: -10, m: 0 }] }));
  ok('single pin is unstable', !r.ok && r.error === 'unstable', r.error);
  r = FEM.solve(M({ prims: [line(1, [0, 0], [4, 0])], supports: [{ x: 0, y: 0, type: 'rollerY' }, { x: 4, y: 0, type: 'rollerY' }], ploads: [{ x: 2, y: 0, fx: 0, fy: -10, m: 0 }] }));
  ok('two rollers slide: unstable', !r.ok && r.error === 'unstable', r.error);
  r = FEM.solve(M({ prims: [line(1, [0, 0], [4, 0]), line(2, [6, 0], [9, 0])], supports: [{ x: 0, y: 0, type: 'clamp' }], ploads: [{ x: 4, y: 0, fx: 0, fy: -10, m: 0 }] }));
  ok('floating second piece is named as such', !r.ok && r.error === 'floating' && r.at && r.at[0] >= 6, r.error + ' ' + JSON.stringify(r.at));
  r = FEM.solve(M({ prims: [line(1, [0, 0], [4, 0])], ploads: [{ x: 4, y: 0, fx: 0, fy: -10, m: 0 }] }));
  ok('no support message', r.error === 'nosupport');
  r = FEM.solve(M({ prims: [line(1, [0, 0], [4, 0])], supports: [{ x: 0, y: 0, type: 'clamp' }] }));
  ok('no load message', r.error === 'noload');
  r = FEM.solve(M({}));
  ok('empty message', r.error === 'empty');
}
// 12. long chain of many elements stays solvable (pivot threshold not too strict)
{
  const pts = []; for (let i = 0; i <= 60; i++) pts.push([i * 0.5, 0.02 * Math.sin(i)]);
  const r = FEM.solve(M({ prims: [{ id: 1, kind: 'free', pts, closed: false }], supports: [{ x: pts[0][0], y: pts[0][1], type: 'clamp' }], ploads: [{ x: pts[60][0], y: pts[60][1], fx: 0, fy: -1, m: 0 }] }));
  ok('30 m wavy cantilever solves', r.ok, r.msg);
  close('wavy cantilever ~ PL^3/3EI', r.maxDisp, 1e3 * 27000 / (3 * EI), 2e-2);
}
// 13. element stiffness equals T^T k T
{
  const el = { L: 2.3, c: Math.cos(1.1), s: Math.sin(1.1) }, k = FEM.elemK(el, E, A, I);
  const L = el.L, a = E * A / L, b = 12 * EI / L ** 3, d = 6 * EI / L ** 2, f = 4 * EI / L, g = 2 * EI / L;
  const kl = [[a, 0, 0, -a, 0, 0], [0, b, d, 0, -b, d], [0, d, f, 0, -d, g], [-a, 0, 0, a, 0, 0], [0, -b, -d, 0, b, -d], [0, d, g, 0, -d, f]];
  const T = Array.from({ length: 6 }, () => Array(6).fill(0));
  [0, 3].forEach(o => { T[o][o] = el.c; T[o][o + 1] = el.s; T[o + 1][o] = -el.s; T[o + 1][o + 1] = el.c; T[o + 2][o + 2] = 1; });
  let maxErr = 0, maxV = 0;
  for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) { let v = 0; for (let p = 0; p < 6; p++) for (let q = 0; q < 6; q++) v += T[p][i] * kl[p][q] * T[q][j]; maxErr = Math.max(maxErr, Math.abs(v - k[i * 6 + j])); maxV = Math.max(maxV, Math.abs(v)); }
  ok('elemK = T^T k T', maxErr < 1e-9 * maxV, maxErr / maxV);
}
// ---- shape recognition (y up, 1 unit = 1 px here) ----
function wobble(i) { return Math.sin(i * 1.7) * 2.2 + Math.cos(i * 0.6) * 1.8; }
{
  const P = []; for (let i = 0; i <= 40; i++) P.push([20 + i * 5, 100 + i * 1.2 + wobble(i)]);
  const r = FEM.recognize(P, 1);
  ok('wobbly line -> line', r.guess === 'line', r.guess);
  ok('line ends near stroke ends', FEM.dist(r.line.a, P[0]) < 8 && FEM.dist(r.line.b, P[40]) < 8);
}
{
  const P = []; for (let i = 0; i <= 70; i++) { const a = 0.3 + i / 70 * 2 * Math.PI * 1.03, rr = 60 * (1 + 0.12 * Math.sin(2 * a)) + wobble(i); P.push([200 + rr * Math.cos(a), 200 + 0.85 * rr * Math.sin(a)]); }
  const r = FEM.recognize(P, 1);
  ok('rough egg -> circle', r.guess === 'circle', r.guess + ' ' + JSON.stringify(r.circle));
  ok('circle centre and radius sensible', FEM.dist(r.circle.c, [200, 200]) < 10 && Math.abs(r.circle.r - 56) < 10, JSON.stringify(r.circle));
}
{
  const P = []; for (let i = 0; i <= 40; i++) { const a = Math.PI * (1 - i / 40); P.push([200 + 80 * Math.cos(a) + wobble(i) * 0.6, 100 + 80 * Math.sin(a) + wobble(i + 3) * 0.6]); }
  const r = FEM.recognize(P, 1);
  ok('half circle -> arc', r.guess === 'arc', r.guess);
  const arc = FEM.arcThrough(r.arc.a, r.arc.b, r.arc.sweep);
  ok('arc turns clockwise through the top', r.arc.sweep < 0 && Math.abs(arc.r - 80) < 6 && arc.pts[Math.floor(arc.pts.length / 2)][1] > 170, JSON.stringify([r.arc.sweep, arc.r]));
}
{
  const P = []; for (let i = 0; i <= 30; i++) P.push([50 + i * 4, 50 + (i % 6 < 3 ? 30 : -30) * (i / 30)]);
  const r = FEM.recognize(P, 1);
  ok('zigzag -> free', r.guess === 'free', r.guess);
  ok('free keeps a polyline', r.free && r.free.pts.length >= 4);
}
{
  // one-stroke rectangle: closed free shape is available
  const P = []; const C = [[0, 0], [120, 0], [120, 80], [0, 80], [0, 4]];
  for (let k = 0; k < 4; k++) for (let i = 0; i < 12; i++) P.push([50 + C[k][0] + (C[k + 1][0] - C[k][0]) * i / 12 + wobble(i) * .3, 50 + C[k][1] + (C[k + 1][1] - C[k][1]) * i / 12 + wobble(i + 2) * .3]);
  const r = FEM.recognize(P, 1);
  ok('rectangle stroke offers closed free shape', r.free && r.free.closed, r.guess + ' n=' + (r.free && r.free.pts.length));
  ok('rectangle stroke -> 4 straight sides', r.guess === 'poly' && r.poly.closed && r.poly.pts.length === 4, r.guess + ' ' + JSON.stringify(r.poly));
}
{
  const a = FEM.arcThrough([1, 0], [0, 1], Math.PI / 2);
  ok('arcThrough quarter circle centre', Math.abs(a.c[0]) < 1e-9 && Math.abs(a.c[1]) < 1e-9 && Math.abs(a.r - 1) < 1e-9, JSON.stringify(a.c));
}
{
  // portal frame in one stroke: up, across, down
  const P = []; const C = [[0, 0], [3, 120], [150, 124], [152, 2]];
  for (let k = 0; k < 3; k++) for (let i = 0; i <= 14; i++) P.push([40 + C[k][0] + (C[k + 1][0] - C[k][0]) * i / 14 + wobble(i) * .5, 40 + C[k][1] + (C[k + 1][1] - C[k][1]) * i / 14 + wobble(i + 4) * .5]);
  const r = FEM.recognize(P, 1);
  ok('portal stroke -> 3 straight sides', r.guess === 'poly' && !r.poly.closed && r.poly.pts.length === 4, r.guess + ' ' + JSON.stringify(r.poly));
}
{
  // smooth S curve stays a curve
  const P = []; for (let i = 0; i <= 60; i++) P.push([40 + i * 4, 150 + 60 * Math.sin(i / 60 * 2 * Math.PI)]);
  const r = FEM.recognize(P, 1);
  ok('S curve -> free', r.guess === 'free', r.guess);
}
{
  // true hand circles of several sizes stay circles
  let all = true, why = '';
  [25, 45, 80, 140].forEach(rad => [0, 1, 2].forEach(v => {
    const P = []; for (let i = 0; i <= 80; i++) { const a = v + i / 80 * 2 * Math.PI * (0.96 + 0.05 * v), rr = rad * (1 + 0.05 * Math.sin(3 * a + v)) + wobble(i) * 0.7; P.push([300 + rr * Math.cos(a), 300 + rr * Math.sin(a)]); }
    const r = FEM.recognize(P, 1); if (r.guess !== 'circle') { all = false; why += ` r${rad}v${v}:${r.guess}`; }
  }));
  ok('hand circles of many sizes -> circle', all, why);
  // straight lines at many angles and lengths stay lines
  all = true; why = '';
  [30, 80, 200, 330].forEach(len => [0, 0.4, 1.2, 1.57, 2.5].forEach(ang => {
    const P = []; const nn = Math.max(6, len / 6 | 0); for (let i = 0; i <= nn; i++) { const t = i / nn * len, w = wobble(i) * Math.min(1, len / 120); P.push([200 + t * Math.cos(ang) - w * Math.sin(ang), 200 + t * Math.sin(ang) + w * Math.cos(ang)]); }
    const r = FEM.recognize(P, 1); if (r.guess !== 'line') { all = false; why += ` L${len}a${ang}:${r.guess}`; }
  }));
  ok('hand lines of many lengths and angles -> line', all, why);
}

// ---- added after the independent review ----
// members drawn on top of each other must count once
{
  const tip = 10e3 * 1000 / (3 * EI);
  const cases = { 'one line': [line(1, [0, 0], [10, 0])], '0..10 plus 0..5': [line(1, [0, 0], [10, 0]), line(2, [0, 0], [5, 0])],
    '0..8 plus 4..10': [line(1, [0, 0], [8, 0]), line(2, [4, 0], [10, 0])], '0..10 plus 5..10': [line(1, [0, 0], [10, 0]), line(2, [5, 0], [10, 0])],
    'same line twice': [line(1, [0, 0], [10, 0]), line(2, [10, 0], [0, 0])], 'inclined overlap': null };
  Object.keys(cases).forEach((k) => {
    if (!cases[k]) return;
    const r = FEM.solve(M({ prims: cases[k], supports: [{ x: 0, y: 0, type: 'clamp' }], ploads: [{ x: 10, y: 0, fx: 0, fy: -10, m: 0 }] }));
    ok('overlap ' + k + ' solves', r.ok, r.msg); if (r.ok) close('overlap ' + k + ': tip deflection', r.maxDisp, tip, 1e-6);
  });
  const r = FEM.solve(M({ prims: [line(1, [0, 0], [6, 8]), line(2, [3, 4], [6, 8])], supports: [{ x: 0, y: 0, type: 'clamp' }], ploads: [{ x: 6, y: 8, fx: 8, fy: -6, m: 0 }] }));
  close('inclined overlap: tip deflection', r.maxDisp, 10e3 * 1000 / (3 * EI), 1e-5);
  // a load spread along a member that lies partly under another one is still applied once per drawn load
  const r2 = FEM.solve(M({ prims: [line(1, [0, 0], [10, 0]), line(2, [0, 0], [5, 0])], supports: [{ x: 0, y: 0, type: 'clamp' }], dloads: [{ prim: 1, w: 2, dir: 'down' }] }));
  close('overlap with spread load: sum of loads', r2.sums.fy, -20, 1e-9); close('overlap with spread load: tip', r2.maxDisp, 2e3 * 1e4 / (8 * EI), 1e-6);
}
// a piece that can still spin or slide is always caught, whatever its size or section
{
  const thin = { A: 3.14e-4, I: 0.785e-8 };
  const bar = (b, extra) => FEM.solve(Object.assign(M({ prims: [line(1, [0, 0], b)], supports: [{ x: 0, y: 0, type: 'pin' }],
    ploads: [{ x: b[0], y: b[1], fx: 10 * b[0] / Math.hypot(b[0], b[1]), fy: 10 * b[1] / Math.hypot(b[0], b[1]), m: 0 }] }), extra || {}));
  [[5, 12], [10, 10], [3, 4]].forEach((b) => { const r = bar(b, thin); ok('thin bar on one pin ' + b + ' is unstable', !r.ok && r.error === 'unstable', r.ok ? 'solved ' + r.maxDisp : r.error); });
  let r = bar([300, 400]); ok('long bar on one pin is unstable', !r.ok && r.error === 'unstable', r.ok ? 'solved' : r.error);
  let bad = 0; for (let i = 0; i < 300; i++) { const a = i * 0.0209 + 0.01, L = [0.5, 5, 20, 100, 500][i % 5]; const q = bar([L * Math.cos(a), L * Math.sin(a)], i % 2 ? thin : {}); if (q.ok || q.error !== 'unstable') bad++; }
  ok('300 single-pinned bars at many angles and sizes: all unstable', bad === 0, bad + ' wrong');
  const ringP = { id: 1, kind: 'circle', pts: FEM.circlePts([100, 50], 60, 64, -Math.PI / 2), closed: true };
  r = FEM.solve(M({ prims: [ringP], supports: [{ x: 100, y: -10, type: 'pin' }], dloads: [{ prim: 1, w: 50, dir: 'normal' }] }));
  ok('ring on one pin is unstable', !r.ok && r.error === 'unstable', r.ok ? 'solved' : r.error);
  r = FEM.solve(Object.assign(M({ prims: [line(1, [-9, 0], [0, 12]), line(2, [0, 12], [9, 0])], supports: [{ x: 0, y: 12, type: 'pin' }], ploads: [{ x: -9, y: 0, fx: 0, fy: -1, m: 0 }, { x: 9, y: 0, fx: 0, fy: -1, m: 0 }] }), thin));
  ok('inverted V on one pin is unstable', !r.ok && r.error === 'unstable', r.ok ? 'solved' : r.error);
  // three rollers whose lines of action meet in one point cannot stop a spin about it; in line they cannot stop a slide
  r = FEM.solve(M({ prims: [line(1, [0, 0], [4, 0])], supports: [{ x: 0, y: 0, type: 'rollerY' }, { x: 2, y: 0, type: 'rollerY' }, { x: 4, y: 0, type: 'rollerY' }], ploads: [{ x: 1, y: 0, fx: 0, fy: -1, m: 0 }] }));
  ok('three rollers in a row still slide', !r.ok && r.error === 'unstable', r.error);
  r = FEM.solve(M({ prims: [line(1, [0, 0], [4, 0])], supports: [{ x: 0, y: 0, type: 'rollerY' }, { x: 4, y: 0, type: 'rollerY' }, { x: 2, y: 0, type: 'rollerX' }], ploads: [{ x: 1, y: 0, fx: 0, fy: -1, m: 0 }] }));
  ok('two rollers and a side roller hold a beam', r.ok, r.msg);
  r = FEM.solve(M({ prims: [line(1, [0, 0], [4, 0])], supports: [{ x: 0, y: 0, type: 'pin' }, { x: 4, y: 0, type: 'rollerX' }], ploads: [{ x: 2, y: 0, fx: 0, fy: -1, m: 0 }] }));
  ok('pin and a side roller in line with it can still spin', !r.ok && r.error === 'unstable', r.ok ? 'solved' : r.error);
}
// very flexible but properly held structures get an answer, not "unstable"
{
  let r = FEM.solve(M({ prims: [line(1, [0, 0], [190, 0])], supports: [{ x: 0, y: 0, type: 'clamp' }], dloads: [{ prim: 1, w: 5, dir: 'down' }] }));
  ok('190 m cantilever solves', r.ok, r.msg); if (r.ok) close('190 m cantilever wL^4/8EI', r.maxDisp, 5e3 * Math.pow(190, 4) / (8 * EI), 1e-4);
  r = FEM.solve(M({ prims: [line(1, [0, 0], [500, 0])], supports: [{ x: 0, y: 0, type: 'pin' }, { x: 500, y: 0, type: 'rollerY' }], dloads: [{ prim: 1, w: 5, dir: 'down' }] }));
  ok('500 m simple beam solves', r.ok, r.msg); if (r.ok) close('500 m beam 5wL^4/384EI', r.maxDisp, 5 * 5e3 * Math.pow(500, 4) / (384 * EI), 1e-4);
  r = FEM.solve(Object.assign(M({ prims: [line(1, [0, 0], [6, 0])], supports: [{ x: 0, y: 0, type: 'clamp' }], ploads: [{ x: 6, y: 0, fx: 0, fy: -10, m: 0 }] }), { A: 0.785e-4, I: 0.0491e-8 }));
  ok('6 m rod of 10 mm solves', r.ok, r.msg);
}
// a load a hair away from the end does not depend on the drawing direction; lost loads are counted
{
  const run = (a, b) => FEM.solve(M({ prims: [line(1, a, b)], supports: [{ x: 0, y: 0, type: 'clamp' }], ploads: [{ x: 9.998, y: 0, fx: 0, fy: -1, m: 0 }] }));
  const r1 = run([0, 0], [10, 0]), r2 = run([10, 0], [0, 0]);
  ok('load 2 mm from the end, both drawing directions', r1.ok && r2.ok && Math.abs(r1.maxDisp - r2.maxDisp) < 1e-9 * r1.maxDisp, (r1.msg || r1.maxDisp) + ' / ' + (r2.msg || r2.maxDisp));
  const r3 = FEM.solve(M({ prims: [line(1, [0, 0], [10, 0])], supports: [{ x: 0, y: 0, type: 'clamp' }], ploads: [{ x: 10, y: 0, fx: 0, fy: -1, m: 0 }, { x: 5, y: 3, fx: 0, fy: -7, m: 0 }] }));
  ok('a load that is not on the structure is counted as lost', r3.ok && r3.lost === 1 && Math.abs(r3.sums.fy + 1) < 1e-9, JSON.stringify([r3.lost, r3.sums]));
  const r4 = FEM.solve(M({ prims: [line(1, [0, 0], [4, 0])], supports: [{ x: 0, y: 0, type: 'clamp' }], ploads: [{ x: 4, y: 0, fx: 0, fy: -10, m: 0 }] }));
  ok('nothing lost in the plain case', r4.lost === 0);
}
// recognition cases from the review
{
  const roof = (deg) => { const h = Math.PI * (180 - deg) / 360, P = []; for (let i = 0; i <= 30; i++) P.push([100 + 150 * Math.cos(h) * i / 30, 300 - 150 * Math.sin(h) * i / 30]); for (let i = 1; i <= 30; i++) P.push([100 + 150 * Math.cos(h) * (1 + i / 30), 300 - 150 * Math.sin(h) * (1 - i / 30)]); return P; };
  let why = '', good = true;
  [90, 105, 110, 120, 135, 140, 150].forEach((d) => { const r = FEM.recognize(roof(d), 1); if (r.guess !== 'poly' || r.poly.pts.length !== 3) { good = false; why += ' ' + d + ':' + r.guess; } });
  ok('two-member roofs of many pitches -> 2 straight sides', good, why);
  const bow = (sag) => { const P = []; for (let i = 0; i <= 40; i++) { const u = i / 40; P.push([50 + 300 * u, 200 + 4 * sag * 300 * u * (1 - u) + 1.5 * Math.sin(i * 1.7)]); } return P; };
  why = ''; good = true;
  [0.02, 0.04, 0.06, 0.08].forEach((sg) => { const r = FEM.recognize(bow(sg), 1); if (r.guess !== 'line') { good = false; why += ' ' + sg + ':' + r.guess; } });
  ok('smoothly bowed hand lines stay lines', good, why);
  const arcP = (deg) => { const P = []; for (let i = 0; i <= 60; i++) { const a = 0.3 + deg * Math.PI / 180 * i / 60; P.push([200 + 90 * Math.cos(a), 200 + 90 * Math.sin(a)]); } return P; };
  ok('an open 280 degree curve is an arc, not a circle', FEM.recognize(arcP(280), 1).guess === 'arc', FEM.recognize(arcP(280), 1).guess);
  ok('a 330 degree curve is a circle', FEM.recognize(arcP(330), 1).guess === 'circle', FEM.recognize(arcP(330), 1).guess);
  ok('a quarter curve is an arc', FEM.recognize(arcP(90), 1).guess === 'arc', FEM.recognize(arcP(90), 1).guess);
  const ngon = (k) => { const P = []; for (let s = 0; s < k; s++) for (let i = 0; i < 12; i++) { const a0 = 2 * Math.PI * s / k, a1 = 2 * Math.PI * (s + 1) / k, u = i / 12; P.push([200 + 90 * (Math.cos(a0) * (1 - u) + Math.cos(a1) * u), 200 + 90 * (Math.sin(a0) * (1 - u) + Math.sin(a1) * u)]); } P.push([290, 200]); return P; };
  [3, 4, 5, 6].forEach((k) => { const r = FEM.recognize(ngon(k), 1); ok(k + '-sided shape -> straight sides', r.guess === 'poly' && r.poly.pts.length === k, r.guess + ' ' + (r.poly && r.poly.pts.length)); });
}
// Inner forces and beam stresses along the members, against hand formulas (outer fibre 10 cm, an IPE 200)
{
  const c = 0.1;
  const atP = (r, x, y) => { let best = null; r.elems.forEach((el) => { if (!el.fs) return; el.fs.forEach((f, k) => { const d = Math.hypot(el.sm[k][0] - x, el.sm[k][1] - y); if (!best || d < best.d - 1e-12) best = { d, f }; }); }); return best.f; };
  const peak = (r, key, lowest) => { let m = lowest ? Infinity : -Infinity; r.elems.forEach((el) => { if (el.fs) el.fs.forEach((f) => { const v = FEM.beamStress(f[0], f[1], f[2], A, I, c)[key]; m = lowest ? Math.min(m, v) : Math.max(m, v); }); }); return m; };
  for (const flip of [false, true]) {
    const t = flip ? ' (drawn tip to root)' : '';
    const r = FEM.solve(M({ prims: [flip ? line(1, [4, 0], [0, 0]) : line(1, [0, 0], [4, 0])], supports: [{ x: 0, y: 0, type: 'clamp' }], ploads: [{ x: 4, y: 0, fx: 0, fy: -10, m: 0 }] }));
    close('cantilever |M| at the root = PL' + t, Math.abs(atP(r, 0, 0)[2]), 40e3, 1e-9);
    close('cantilever |M| at the middle = PL/2' + t, Math.abs(atP(r, 2, 0)[2]), 20e3, 1e-9);
    ok('cantilever M at the tip = 0' + t, Math.abs(atP(r, 4, 0)[2]) < 1e-6);
    close('cantilever |V| = P' + t, Math.abs(atP(r, 2, 0)[1]), 10e3, 1e-9);
    ok('cantilever top fibre in tension (hogging)' + t, (flip ? 1 : -1) * atP(r, 0, 0)[2] > 0);
    close('cantilever bending stress PLc/I' + t, peak(r, 'bend'), 40e3 * c / I, 1e-9);
    close('cantilever highest normal stress +PLc/I' + t, peak(r, 'top'), 40e3 * c / I, 1e-9);
    close('cantilever lowest normal stress -PLc/I' + t, peak(r, 'low', true), -40e3 * c / I, 1e-9);
    close('cantilever shear stress P/A' + t, peak(r, 'sh'), 10e3 / A, 1e-9);
    close('cantilever von Mises sqrt(s^2 + 3t^2)' + t, peak(r, 'vm'), Math.hypot(40e3 * c / I, Math.sqrt(3) * 10e3 / A), 1e-9);
  }
  const ss = FEM.solve(M({ prims: [line(1, [0, 0], [6, 0])], supports: [{ x: 0, y: 0, type: 'pin' }, { x: 6, y: 0, type: 'rollerY' }], dloads: [{ prim: 1, w: 5, dir: 'down' }] }));
  close('SS UDL M at midspan wL^2/8', atP(ss, 3, 0)[2], 22.5e3, 1e-9);
  close('SS UDL M at 1.5 m w x (L - x)/2', atP(ss, 1.5, 0)[2], 5e3 * 1.5 * 4.5 / 2, 1e-9);
  close('SS UDL |V| at the end wL/2', Math.abs(atP(ss, 0, 0)[1]), 15e3, 1e-9);
  const cc = Math.cos(0.7), sn = Math.sin(0.7);
  const bar = FEM.solve(M({ prims: [line(1, [0, 0], [3 * cc, 3 * sn])], supports: [{ x: 0, y: 0, type: 'clamp' }], ploads: [{ x: 3 * cc, y: 3 * sn, fx: 100 * cc, fy: 100 * sn, m: 0 }] }));
  close('inclined bar axial stress N/A', peak(bar, 'ax'), 100e3 / A, 1e-9);
  ok('inclined bar has no bending', peak(bar, 'bend') < 1e-3, peak(bar, 'bend'));
  const pull = FEM.solve(M({ prims: [line(1, [0, 0], [4, 0])], supports: [{ x: 0, y: 0, type: 'clamp' }], dloads: [{ prim: 1, w: 3, dir: 'right' }] }));
  close('load along the member: N at the root = pL', atP(pull, 0, 0)[0], 12e3, 1e-9);
  close('load along the member: N halfway = pL/2', atP(pull, 2, 0)[0], 6e3, 1e-9);
  const pf = FEM.solve(M({ prims: [line(1, [0, 0], [0, 3]), line(2, [0, 3], [5, 3]), line(3, [5, 3], [5, 0])], supports: [{ x: 0, y: 0, type: 'pin' }, { x: 5, y: 0, type: 'pin' }], ploads: [{ x: 0, y: 3, fx: 10, fy: 0, m: 0 }], dloads: [{ prim: 2, w: 5, dir: 'down' }] }));
  let mc = null, mb = null;
  pf.elems.forEach((el) => { if (!el.fs) return; [[0, el.a], [el.fs.length - 1, el.b]].forEach(([k, nd]) => { const q = pf.nodes[nd]; if (Math.hypot(q.x, q.y - 3) < 1e-9) { if (Math.abs(el.c) < 1e-9) mc = el.fs[k][2]; else mb = el.fs[k][2]; } }); });
  close('portal: the moment turns the corner unchanged', Math.abs(mc), Math.abs(mb), 1e-9);
  close('portal: column top moment = horizontal reaction x height', Math.abs(mc), Math.abs(pf.reactions.filter((q) => q.x === 0)[0].rx) * 3e3, 1e-9);
}
{
  // principal stresses of a beam section, by Mohr's circle: at the centre line sigma = N/A meets tau = V/A, at the outer fibres tau = 0
  const A = 1e-2, I = 1e-4, c = 0.1, s = FEM.beamStress(-200e3, 50e3, 0, A, I, c);   // -20 MPa axial, 5 MPa shear, no bending
  const R = Math.sqrt(100e12 + 25e12);
  close('principal: pure compression with shear, sigma1 = -10 + sqrt(10^2 + 5^2) MPa', s.p1, -10e6 + R, 1e-12);
  close('principal: at the centre line sigma3 = -10 - sqrt(10^2 + 5^2) MPa, below the -20 MPa at the fibres', s.p3, -10e6 - R, 1e-12);
  const b = FEM.beamStress(0, 0, 30e3, A, I, c);   // pure bending: 30 MPa at the fibres
  close('principal: pure bending, sigma1 = +30 MPa', b.p1, 30e6, 1e-12);
  close('principal: pure bending, sigma3 = -30 MPa', b.p3, -30e6, 1e-12);
  const v = FEM.beamStress(0, 20e3, 0, A, I, c);   // pure shear 2 MPa
  close('principal: pure shear, sigma1 = tau', v.p1, 2e6, 1e-12);
  close('principal: pure shear, sigma3 = -tau', v.p3, -2e6, 1e-12);
}
// load on one span, and a line load along a direction vector
{
  const L = 5, q = 8, sup = [{ x: 0, y: 0, type: 'pin' }, { x: L, y: 0, type: 'rollerY' }, { x: 2 * L, y: 0, type: 'rollerY' }];
  const beam = line(1, [0, 0], [2 * L, 0]);
  const r = FEM.solve(M({ prims: [beam], supports: sup, dloads: [{ prim: 1, w: q, dir: 'down', s0: 0, s1: L }] }));
  const R = (x) => r.reactions.find((z) => Math.abs(z.x - x) < 1e-9).ry;
  ok('span load: two-span beam solves', r.ok, r.msg);
  close('span load on the first span: end reaction 7qL/16', R(0), 7 * q * L / 16, 1e-9);
  close('span load: middle reaction 5qL/8', R(L), 5 * q * L / 8, 1e-9);
  close('span load: far end pulls down qL/16', R(2 * L), -q * L / 16, 1e-9);
  // a span that ends between mesh points gets its own cut
  const r2 = FEM.solve(M({ prims: [line(1, [0, 0], [6, 0])], supports: [{ x: 0, y: 0, type: 'pin' }, { x: 6, y: 0, type: 'rollerY' }], dloads: [{ prim: 1, w: 10, dir: 'down', s0: 0, s1: 2.3 }] }));
  close('part load 0 to 2.3 m on a 6 m beam: far reaction q a^2 / 2L', r2.reactions[1].ry, 10 * 2.3 * 2.3 / 12, 1e-9);
  // a vector (1, -1) at 5 sqrt(2) kN/m is 5 down and 5 to the right
  const a = FEM.solve(M({ prims: [line(1, [0, 0], [6, 0])], supports: [{ x: 0, y: 0, type: 'pin' }, { x: 6, y: 0, type: 'rollerY' }], dloads: [{ prim: 1, w: 5 * Math.SQRT2, dir: 'vec', d: [1, -1] }] }));
  const b = FEM.solve(M({ prims: [line(1, [0, 0], [6, 0])], supports: [{ x: 0, y: 0, type: 'pin' }, { x: 6, y: 0, type: 'rollerY' }], dloads: [{ prim: 1, w: 5, dir: 'down' }, { prim: 1, w: 5, dir: 'right' }] }));
  close('vector line load: same reaction as its two parts (x)', a.reactions[0].rx, b.reactions[0].rx, 1e-9);
  close('vector line load: same reaction as its two parts (y)', a.reactions[1].ry, b.reactions[1].ry, 1e-9);
  close('vector line load: same deflection', a.maxDisp, b.maxDisp, 1e-9);
  // a closed member: a span that runs past its first point
  const ring = { id: 1, kind: 'circle', pts: FEM.circlePts([0, 0], 1, 64, -Math.PI / 2), closed: true, c: [0, 0], r: 1 };
  const cum = FEM.primCum(ring), Lr = cum[cum.length - 1];
  ok('span on a ring: the wrap-around test', FEM.inSpan(0.1, Lr - 0.5, 0.5) && FEM.inSpan(Lr - 0.1, Lr - 0.5, 0.5) && !FEM.inSpan(1, Lr - 0.5, 0.5));
  close('position along a member', FEM.primPos(line(1, [0, 0], [6, 0]), 2.5, 0, 1e-6), 2.5, 1e-12);
  ok('a point off the member has no position', FEM.primPos(line(1, [0, 0], [6, 0]), 2.5, 1, 1e-6) === -1);
}
console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
