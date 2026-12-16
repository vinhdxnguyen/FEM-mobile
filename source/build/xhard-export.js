// Runs the hard sketches of hard-cases.js through the app's solver and writes the mesh and the app's answers to /tmp/xhard.json
// for xhard.py, which solves each one again by a separately written method in extended precision.
const FEM = require(process.env.FEM_CORE || '/home/user/fem/src/core.js');
const H = require('./hard-cases.js')(FEM), base = H.base, cases = H.cases;
const out = {};
Object.keys(cases).forEach((k) => {
  const m = Object.assign({ ploads: [], dloads: [] }, base, cases[k]);
  const t0 = Date.now(), r = FEM.modes(m, 6), ms = Date.now() - t0, mesh = FEM.buildMesh(m, r.ok && r.div ? r.div : FEM.MODE_DIV);   // the mesh the app solved on
  const fix = []; mesh.nodes.forEach(() => fix.push(0, 0, 0));
  m.supports.forEach((s) => { const n = mesh.find(s.x, s.y); if (s.type === 'pin' || s.type === 'clamp') { fix[3 * n] = 1; fix[3 * n + 1] = 1; } if (s.type === 'clamp') fix[3 * n + 2] = 1; if (s.type === 'rollerY') fix[3 * n + 1] = 1; if (s.type === 'rollerX') fix[3 * n] = 1; });
  out[k] = { E: m.E, A: m.A, I: m.I, rho: m.rho, nodes: mesh.nodes.map((n) => [n.x, n.y]), elems: mesh.elems.filter((e) => !e.dup).map((e) => [e.a, e.b]), fix,
    ok: r.ok, msg: r.msg, nrig: r.nrig, f: r.ok ? r.modes.map((x) => x.f) : [], err: r.ok ? r.modes.map((x) => x.err) : [], iters: r.iters, converged: r.converged, ms };
});
require('fs').writeFileSync(process.env.XHARD_OUT || '/tmp/xhard.json', JSON.stringify(out));
console.log(Object.keys(out).length + ' cases written');
