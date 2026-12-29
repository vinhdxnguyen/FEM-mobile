// Solves the floaters that the ML Floater model learns from, with the app's own example, loads and solver (source/src), and writes them to out/.
//   node floater-data.js              3,200 floaters drawn at random and 832 at the corners of the ranges
//   node floater-data.js 1000 7       another number, and another seed
//   node floater-data.js 3200 1 1 0   on another mesh (0 Coarse, 1 Normal, 2 Fine, where the example opens), and without the corners
// Each floater is drawn at random, the same ones for the same seed: 9 to 21 stiffeners across a pontoon, the height of their webs, the diameter of the outer
// columns, the three plate thicknesses and E, each from the range the app offers and a little beyond it, so that its ends lie inside. In one of four floaters
// each value sits at one of its ends as often as anywhere between them, because the ends of several ranges at once are the hardest to learn. The corners are
// every number of stiffeners with each of the other six values at one of its ends, a little beyond the range the app offers, so that the corners of that range lie inside too.
// Each is solved four times on the Fine mesh, where every stiffener of the drawing has a line of its own: own weight, ballast and still water at 20 m draft; what one metre of draft adds; a level push of 1 N on the centre
// column along x, and along y. What is kept is the change of shape (the movement less that of a rigid body) times E / 200 GPa, for one third of the floater,
// the mean of the three (the round plates' middles are not meshed alike in all three, so they differ a little).
const { Worker, isMainThread, workerData, parentPort } = require('worker_threads'), fs = require('fs'), path = require('path'), os = require('os');
const RANGE = { hw: [200, 420], D: [10, 15], t1: [0.020, 0.050], t2: [0.018, 0.045], t3: [0.012, 0.035], E: [70e9, 220e9] }, KEYS = Object.keys(RANGE), N = [9, 21], WIDER = 0.03, DRAWN = [15, 300, 12.5, 0.032, 0.028, 0.020, 200e9], LEVEL = 2;
const src = (f) => require(path.join(__dirname, '..', 'src', f)), out = path.join(__dirname, 'out');
function app() {
  global.FEMW = src('femcore.js'); global.FEMS = src('core3s.js'); global.FEM3 = src('core3d.js'); global.FEMHeat = src('heat.js');
  return { X: src('models3s.js'), ML: src('mlfloater.js'), F: global.FEMS };
}
const random = (s) => () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
/* the values of one floater: [n, hw, D, t1, t2, t3, E]; wide: how far beyond its ends each range goes, as a share of it */
function draw(u, wide, ends) {
  for (let q = 0; q < 5; q++) u();
  const p = [N[0] + Math.min(N[1] - N[0], Math.floor(u() * (N[1] - N[0] + 1)))], edge = u() < ends;
  KEYS.forEach((k) => { const [a, b] = RANGE[k], lo = a - wide * (b - a), hi = b + wide * (b - a), e = u(), v = u(); p.push(edge && e < 1 / 3 ? lo : edge && e > 2 / 3 ? hi : lo + (hi - lo) * v); });
  return p;
}
/* the j-th corner: each of the 13 counts with each of the 64 choices of ends for the other six */
const CORNERS = 832;
function corner(j, wide) { return [N[0] + j % 13].concat(KEYS.map((k, q) => { const [a, b] = RANGE[k]; return Math.floor(j / 13) >> q & 1 ? b + wide * (b - a) : a - wide * (b - a); })); }
function floater(X, p, level) {
  const ex = X.build('mlfloater', level, { n: p[0], hw: p[1], D: p[2] }), cfg = X.defaults(ex);
  cfg.mats.forEach((m, j) => { m.t = p[3 + j]; m.E = p[6]; });
  return { ex, cfg };
}
const C3 = [1, -0.5, -0.5], S3 = [0, Math.sqrt(3) / 2, -Math.sqrt(3) / 2];
/* The floater is three times the same part. of: the number of the node in the third that stands for this one, turn: by how many times 120 degrees it is turned from it, list: the
   nodes of the third. Found on the floater as drawn: the mesh has the same nodes in the same order whatever the values are. */
function thirds(Xn) {
  var nn = Xn.length / 3, i, k;
  var T = new Map(), key = function (x, y, z) { return Math.round(x * 1e3) + ',' + Math.round(y * 1e3) + ',' + Math.round(z * 1e3); };
  for (i = 0; i < nn; i++) T.set(key(Xn[3 * i], Xn[3 * i + 1], Xn[3 * i + 2]), i);
  function at(x, y, z) { for (var a = -1; a < 2; a++) for (var b = -1; b < 2; b++) { var v = T.get(key(x + a * 1e-3, y + b * 1e-3, z)); if (v !== undefined && Math.hypot(Xn[3 * v] - x, Xn[3 * v + 1] - y) < 1e-4) return v; } return -1; }
  var of = new Int32Array(nn).fill(-1), turn = new Uint8Array(nn), list = [];
  for (i = 0; i < nn; i++) {
    if (of[i] >= 0) continue; of[i] = list.length; list.push(i);
    var x = Xn[3 * i], y = Xn[3 * i + 1], z = Xn[3 * i + 2], q = [1, 2].map(function (k) { return at(C3[k] * x - S3[k] * y, S3[k] * x + C3[k] * y, z); });
    if (q[0] >= 0 && q[1] >= 0 && q[0] !== i) for (k = 0; k < 2; k++) { of[q[k]] = of[i]; turn[q[k]] = k + 1; }
  }
  return { nn: nn, of: of, turn: turn, list: list };
}
/* One third of the four cases (weight and water, a metre of draft, the push along x, along y), the mean of the three thirds. */
function gather(t, U) {
  var m = 6 * t.list.length, Y = new Float64Array(4 * m), cnt = new Float64Array(t.list.length), i, j, k, d; for (i = 0; i < t.nn; i++) cnt[t.of[i]]++;
  for (i = 0; i < t.nn; i++) {
    k = t.turn[i]; var c = C3[k], s = S3[k], g = 1 / cnt[t.of[i]];
    for (j = 0; j < 4; j++) for (d = 0; d < 6; d += 3) {
      var v = [0, 1, 2].map(function (e) { var o = 6 * i + d + e; return j < 2 ? U[j][o] : j === 2 ? c * U[2][o] + s * U[3][o] : -s * U[2][o] + c * U[3][o]; }), o = j * m + 6 * t.of[i] + d;
      Y[o] += g * (c * v[0] + s * v[1]); Y[o + 1] += g * (-s * v[0] + c * v[1]); Y[o + 2] += g * v[2];
    }
  }
  return Y;
}
module.exports = { thirds, gather, app, random, draw, corner, CORNERS, floater, RANGE, KEYS, N, DRAWN, LEVEL };

if (require.main === module && isMainThread) {
  const count = +process.argv[2] || 3200, seed = +process.argv[3] || 1, level = process.argv[4] === undefined ? LEVEL : +process.argv[4], corners = process.argv[5] === undefined ? CORNERS : +process.argv[5], W = Math.max(1, Math.min(16, os.cpus().length)), t0 = Date.now(); fs.mkdirSync(out, { recursive: true });
  Promise.all(Array.from({ length: W }, (_, w) => new Promise((done, fail) => new Worker(__filename, { workerData: { w, W, count, seed, level, corners } }).on('error', fail).on('message', done)))).then((m) => {
    const secs = (Date.now() - t0) / 1000; fs.writeFileSync(path.join(out, 'floaters.json'), JSON.stringify(Object.assign({ floaters: count + corners, corners, seed, shards: W, range: Object.assign({ n: N }, RANGE), wider: WIDER, level, secs }, m[0])));
    const { X, ML } = app(), M = floater(X, DRAWN, level).ex.model, t = thirds(M.X), list = (v) => Array.from(v);   // the mesh as drawn, by which floater-train.py measures the strains
    fs.writeFileSync(path.join(out, 'floater-mesh.json'), JSON.stringify({ X: list(M.X), conn: list(M.conn), of: list(t.of), turn: list(t.turn) }));
    console.log(count + corners + ' floaters solved in ' + secs.toFixed(0) + ' s');
  });
} else if (!isMainThread && workerData && workerData.count) {
  const { X, ML, F } = app(), { w, W, count, seed, level, corners } = workerData, it = X.LIST.find((x) => x.id === 'mlfloater'), fy = fs.openSync(path.join(out, 'floaters.' + w + '.f32'), 'w'), P = [];
  it.nums.forEach((q) => { if (q.key !== 'n') { const s = WIDER * (q.hi - q.lo) * 1.001; q.lo -= s; q.hi += s; } });
  const T = thirds(floater(X, DRAWN, level).ex.model.X), save = () => fs.writeFileSync(path.join(out, 'floaters.' + w + '.json'), JSON.stringify(P)); let info;
  for (let i = w; i < count + corners; i += W) {
    const p = i >= count ? corner(i - count, WIDER) : draw(random(Math.imul(seed, 1000003) + Math.imul(i, 7919)), WIDER, 0.25), { ex, cfg } = floater(X, p, level), Xn = ex.model.X;
    const at = (d) => { cfg.draft = d; return X.conditions(ex, cfg).F.slice(); }, bc = X.conditions(ex, cfg), F20 = at(20), F21 = at(21), one = F21.map((v, k) => v - F20[k]), push = [0, 1].map((k) => { const c = Object.assign({}, cfg, { g: 0, loads: [{ r: 'Centre column', k: 'f', v: 1, d: [1 - k, k, 0] }] }); return X.conditions(ex, c).F.slice(); });
    cfg.draft = 20; X.conditions(ex, cfg);
    const m = 6 * T.list.length, Y = new Float32Array(4 * m), U = [F20, one, push[0], push[1]].map((f) => {
      const s = F.solve(ex.model, bc.fix, f); if (!s.ok) throw new Error(s.error + ' ' + s.msg);
      const u = Float64Array.from(s.U); ML.addRigid(u, Xn, ML.bodyOf(Xn, u).map((v) => -v)); return u;
    });
    gather(T, U).forEach((v, k) => { Y[k] = v * p[6] / 200e9; });
    fs.writeSync(fy, Buffer.from(Y.buffer)); P.push([i].concat(p)); if (P.length % 25 === 0) save();
  }
  fs.closeSync(fy); save();
  info = { nodes: T.nn, third: T.list.length }; parentPort.postMessage(info);
}
