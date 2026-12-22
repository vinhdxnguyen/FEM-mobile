// Solves the plates that the ML Plate model learns from, with the app's own example, loads and solver (source/src), and writes them to out/.
//   node plate-data.js                 12,000 plates to learn from and 4,000 to test on
//   node plate-data.js 6000 2000 7     other numbers, and another seed
// Each plate is drawn at random, the same ones for the same seed:
//   its short side is 1 m and the long one 1 to 3 m, the thickness up to 1/10 of the short side, each of the four edges simply supported or fixed,
//   and a pressure on a rectangle anywhere on it, whose sides are 1/10 of the plate's or longer (half of them evenly spread, half towards the small ones).
// What is kept of a plate: ten numbers (r, tau, the four edges, and the middle and the lengths of the loaded rectangle as shares of the sides), and at the
// 33 x 33 nodes of the Normal mesh the movement w and the two slopes, in the units that take the load, the size and the stiffness out (see plate-train.py):
//   w D / (P b^2),  turn about y x a D / (P b^2),  turn about x x b D / (P b^2),   P = pressure x loaded area,  D = E t^3 / 12 (1 - nu^2),  b = the short side
const { Worker, isMainThread, workerData, parentPort } = require('worker_threads'), fs = require('fs'), path = require('path'), os = require('os');
const N = 33, NP = 10, NY = 3 * N * N, WIDER = 0.02;   // the plates to learn from go 2 % beyond the range the app allows, so that its ends lie inside
const RANGE = { r: [1 / 3, 1], tau: [0, 0.1], part: [0.1, 1] };

if (isMainThread) {
  const [learn, test, seed] = [12000, 4000, 1].map((v, i) => +process.argv[2 + i] || v), out = path.join(__dirname, 'out'), W = Math.max(1, Math.min(16, os.cpus().length));
  fs.mkdirSync(out, { recursive: true });
  (async () => {
    for (const [name, n, wide] of [['learn', learn, WIDER], ['test', test, 0]]) {
      const t0 = Date.now(), P = new Float32Array(n * NP), Y = new Float32Array(n * NY);
      await Promise.all(Array.from({ length: W }, (_, w) => new Promise((done, fail) => new Worker(__filename, { workerData: { w, W, n, seed: seed * 2 + (wide ? 0 : 1), wide } }).on('error', fail).on('message', (m) => {
        for (let k = 0, i = w; i < n; i += W, k++) { P.set(m.P.subarray(k * NP, (k + 1) * NP), i * NP); Y.set(m.Y.subarray(k * NY, (k + 1) * NY), i * NY); }
        done();
      }))));
      fs.writeFileSync(path.join(out, name + '.P.f32'), Buffer.from(P.buffer)); fs.writeFileSync(path.join(out, name + '.Y.f32'), Buffer.from(Y.buffer));
      const secs = (Date.now() - t0) / 1000; console.log(name + ': ' + n + ' plates solved in ' + secs.toFixed(0) + ' s');
      if (wide) fs.writeFileSync(path.join(out, 'data.json'), JSON.stringify({ learn, test, seed, wider: WIDER, range: RANGE, secs }));
    }
  })();
} else {
  const src = (f) => require(path.join(__dirname, '..', 'src', f));
  global.FEMW = src('femcore.js'); const F = global.FEMS = src('core3s.js'); global.FEM3 = src('core3d.js'); global.FEMHeat = src('heat.js'); const X = src('models3s.js');
  const { w, W, n, seed, wide } = workerData, count = Math.ceil((n - w) / W), P = new Float32Array(count * NP), Y = new Float32Array(count * NY);
  const random = (s) => () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const lin = (u, a, b) => a + (b - a) * u, log = (u, a, b) => a * Math.pow(b / a, u);
  for (let i = w, k = 0; i < n; i += W, k++) {
    const u = random(Math.imul(seed + 1, 1000003) + Math.imul(i, 7919)); for (let q = 0; q < 5; q++) u();
    const r = lin(u(), RANGE.r[0] * (1 - wide), 1), tau = Math.max(5e-4, RANGE.tau[1] * (1 + wide) * u()), ed = [0, 1, 2, 3].map(() => (u() < 0.5 ? 1 : 0));
    const part = () => { const small = u() < 0.5, v = u(), lo = RANGE.part[0] * (1 - wide); return small ? log(v, lo, 1) : lin(v, lo, 1); }, lx = part(), ly = part(), x = lin(u(), lx / 2, 1 - lx / 2), y = lin(u(), ly / 2, 1 - ly / 2);
    const a = 1 / r, ex = X.build('mlplate', 1, { a, b: 1, x: (x - 0.5) * a, y: y - 0.5, lx: lx * a, ly }), cfg = X.defaults(ex), m = cfg.mats[0], p = cfg.loads[0].v;
    ['Left edge', 'Right edge', 'Front edge', 'Back edge'].forEach((e, q) => { cfg.sup[e] = ed[q] ? 'fix' : 'ss'; }); m.t = tau;   // at the example's Poisson ratio of 0.3 tau is the thickness itself
    const bc = X.conditions(ex, cfg), s = F.solve(ex.model, bc.fix, bc.F); if (!s.ok) throw new Error(s.msg);
    const unit = m.E * m.t ** 3 / (12 * (1 - m.nu ** 2)) / (p * lx * a * ly), node = ex.blocks[0].nodes;
    P.set([r, tau, ...ed, x, y, lx, ly], k * NP);
    for (let j = 0; j < N * N; j++) { const q = 6 * node[j]; Y[k * NY + 3 * j] = -s.U[q + 2] * unit; Y[k * NY + 3 * j + 1] = s.U[q + 4] * unit * a; Y[k * NY + 3 * j + 2] = -s.U[q + 3] * unit; }   // so that the slopes are those of w in shares of the sides
  }
  parentPort.postMessage({ P, Y }, [P.buffer, Y.buffer]);
}
