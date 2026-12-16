// Exports meshes and the app's frequencies for an independent check in Python.
const FEM = require('/home/user/fem/src/core.js');
const E = 210e9, A = 28.5e-4, I = 1943e-8, rho = 7850;
const line = (id, a, b) => ({ id, kind: 'line', pts: [a, b], closed: false });
const arc = FEM.arcThrough([5, 3], [8, 0], -1.2);
const cases = {
  portal_pinned: { prims: [line(1, [0, 0], [0, 3]), line(2, [0, 3], [5, 3]), line(3, [5, 3], [5, 0])], supports: [{ x: 0, y: 0, type: 'pin' }, { x: 5, y: 0, type: 'pin' }] },
  crooked_frame: { prims: [line(1, [0, 0], [1, 3.2]), line(2, [1, 3.2], [5, 3]), line(3, [5, 3], [4.2, 0]), line(4, [0.5, 1.6], [4.6, 1.5]), { id: 5, kind: 'arc', pts: arc.pts, closed: false, c: arc.c, r: arc.r }],
    supports: [{ x: 0, y: 0, type: 'clamp' }, { x: 4.2, y: 0, type: 'pin' }, { x: 8, y: 0, type: 'rollerY' }] },
  free_frame: { prims: [line(1, [0, 0], [0, 3]), line(2, [0, 3], [5, 3]), line(3, [5, 3], [5, 0]), line(4, [0, 0], [5, 3])], supports: [] },
  ring_on_roller: { prims: [{ id: 1, kind: 'circle', pts: FEM.circlePts([0, 0], 1.5, 64, -Math.PI / 2), closed: true, c: [0, 0], r: 1.5 }], supports: [{ x: 0, y: -1.5, type: 'rollerY' }] }
};
const out = {};
Object.keys(cases).forEach((k) => {
  const m = Object.assign({ ploads: [], dloads: [], E, A, I, rho }, cases[k]);
  const r = FEM.modes(m, 8), mesh = FEM.buildMesh(m, r.ok && r.div ? r.div : FEM.MODE_DIV);   // the mesh the app solved on
  const fix = []; mesh.nodes.forEach(() => fix.push(0, 0, 0));
  m.supports.forEach((s) => { const n = mesh.find(s.x, s.y); if (s.type === 'pin' || s.type === 'clamp') { fix[3 * n] = 1; fix[3 * n + 1] = 1; } if (s.type === 'clamp') fix[3 * n + 2] = 1; if (s.type === 'rollerY') fix[3 * n + 1] = 1; if (s.type === 'rollerX') fix[3 * n] = 1; });
  out[k] = { E, A, I, rho, nodes: mesh.nodes.map((n) => [n.x, n.y]), elems: mesh.elems.filter((e) => !e.dup).map((e) => [e.a, e.b]), fix, nrig: r.nrig, f: r.modes.map((x) => x.f), iters: r.iters, converged: r.converged };
});
require('fs').writeFileSync('/tmp/xcheck.json', JSON.stringify(out));
console.log(Object.keys(out).map((k) => k + ': ' + out[k].nodes.length + ' nodes, nrig ' + out[k].nrig + ', iters ' + out[k].iters).join('\n'));
