// Hard sketches for the vibration modes: not fully held with very short pieces, many near-equal frequencies, extreme sections and sizes.
// Used by xhard-export.js (which hands them to the extended-precision reference in xhard.py) and by test-modes.js (which checks the app against the saved reference values in hard-ref.json).
module.exports = function (FEM) {
  const base = { E: 210e9, A: 28.5e-4, I: 1943e-8, rho: 7850 };
  const L = (id, a, b) => ({ id, kind: 'line', pts: [a, b], closed: false });
  const ring = (id, c, R, ph) => ({ id, kind: 'circle', pts: FEM.circlePts(c, R, 64, ph || 0), closed: true, c, r: R });
  const frame = (pts, id0) => pts.slice(1).map((p, i) => L((id0 || 0) + i + 1, pts[i], p));
  const cases = {};
  function add(name, prims, supports, over) { cases[name] = Object.assign({ prims, supports: supports || [] }, over || {}); }
  add('free 10 m beam, 3.5 mm stub at mid-span', [L(1, [0, 0], [10, 0]), L(2, [5, 0], [5, 0.0035])]);
  add('same beam on one pin', [L(1, [0, 0], [10, 0]), L(2, [5, 0], [5, 0.0035])], [{ x: 0, y: 0, type: 'pin' }]);
  add('free portal 10 x 4 m with a 5 cm circle on a corner', frame([[0, 0], [0, 4], [10, 4], [10, 0]]).concat([ring(9, [0, 4.05], 0.05, -Math.PI / 2)]));
  add('free 8 m beam with a 5 cm circle on its end', [L(1, [-4, 0], [4, 0]), ring(2, [4, 0], 0.05, 0)]);
  add('same, one pin at the far end', [L(1, [-4, 0], [4, 0]), ring(2, [4, 0], 0.05, 0)], [{ x: -4, y: 0, type: 'pin' }]);
  { const prims = [], sup = []; for (let i = 0; i < 20; i++) { prims.push(L(i + 1, [i * 0.5, 0], [i * 0.5, 3 + i * 0.01])); sup.push({ x: i * 0.5, y: 0, type: 'clamp' }); }
    add('20 clamped cantilevers 3.00 to 3.19 m', prims, sup);
    const c = ring(99, [-2, 1], 0.05, 0); add('20 cantilevers and a clamped 5 cm circle', prims.concat([c]), sup.concat([{ x: c.pts[0][0], y: c.pts[0][1], type: 'clamp' }])); }
  { const prims = [], sup = []; for (let i = 0; i < 20; i++) { prims.push(L(i + 1, [i * 0.5, 0], [i * 0.5, 3 + i * 0.00002])); sup.push({ x: i * 0.5, y: 0, type: 'clamp' }); }
    add('20 cantilevers that differ by 0.02 mm each', prims, sup); }
  { const prims = [], sup = []; for (let i = 0; i < 20; i++) { prims.push(L(i + 1, [i * 0.5, 0], [i * 0.5, 3])); sup.push({ x: i * 0.5, y: 0, type: 'clamp' }); }
    add('20 cantilevers exactly alike', prims, sup); }
  add('one piece clamped, one piece free', [L(1, [0, 0], [0, 3]), L(2, [2, 0], [5, 1])], [{ x: 0, y: 0, type: 'clamp' }]);
  add('beam on one roller', [L(1, [0, 0], [6, 0])], [{ x: 2, y: 0, type: 'rollerY' }]);
  add('beam on two side rollers at the same height', [L(1, [0, 0], [6, 0])], [{ x: 0, y: 0, type: 'rollerX' }, { x: 6, y: 0, type: 'rollerX' }]);
  add('leaning frame on a pin and nothing else', frame([[0, 0], [1, 3.2], [5, 3], [4.2, 0]]).concat([L(8, [0.5, 1.6], [4.6, 1.5])]), [{ x: 0, y: 0, type: 'pin' }]);
  add('four loose rings of different size', [ring(1, [0, 0], 1), ring(2, [3, 0], 1.1), ring(3, [6, 0], 1.2), ring(4, [9, 0], 1.3)]);
  add('free triangle', frame([[0, 0], [4, 0], [1, 3], [0, 0]]));
  { const pts = []; for (let i = 0; i <= 120; i++) { const a = i * 0.2, r = 0.3 + 0.05 * a; pts.push([r * Math.cos(a), r * Math.sin(a)]); }
    add('spiral of 120 pieces on one pin', [{ id: 1, kind: 'free', pts, closed: false }], [{ x: pts[0][0], y: pts[0][1], type: 'pin' }]); }
  { const pts = [[0, 0]]; for (let i = 0; i < 12; i++) { const x = i * 0.5; pts.push([x, i % 2 ? 0 : 3], [x + 0.5, i % 2 ? 0 : 3]); }
    add('free meander of 12 legs', frame(pts)); }
  add('free 5 m beam, very thin section', [L(1, [0, 0], [5, 0])], [], { I: 1943e-8 * 1e-9 });
  add('clamped beam at 37 degrees, extremely thin section', [L(1, [0, 0], [4, 3])], [{ x: 0, y: 0, type: 'clamp' }], { I: 1943e-8 * 1e-10 });
  [1e-5, 1e-6, 1e-7, 1e-8, 1e-9].forEach((k) => add('clamped beam at 37 degrees, section ' + k + ' times thinner', [L(1, [0, 0], [4, 3])], [{ x: 0, y: 0, type: 'clamp' }], { I: 1943e-8 * k }));
  [1e-6, 1e-8].forEach((k) => add('free portal at an angle, section ' + k + ' times thinner', frame([[0, 0], [1, 3], [5, 4], [6.5, 0.5]]), [], { I: 1943e-8 * k }));
  add('free frame 5 mm across', frame([[0, 0], [0, 0.003], [0.004, 0.003], [0.004, 0]]));
  add('free frame 500 m across', frame([[0, 0], [0, 300], [400, 300], [400, 0]]));
  add('free frame, very heavy and soft', frame([[0, 0], [0, 3], [5, 3], [5, 0]]), [], { E: 1e6, rho: 1e5 });
  return { base: base, cases: cases };
};
