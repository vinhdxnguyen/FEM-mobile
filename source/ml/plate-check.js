// Tests the model of the ML Plate example as the app uses it, on plates it has never seen, against the app's solver, and writes the errors into src/ml-plate.json.
//   node plate-check.js            2,000 plates from the range it has learned, of any size, thickness, stiffness, Poisson's ratio and load, turned either way
//   node plate-check.js 500 9      other numbers, and another seed
const { Worker, isMainThread, workerData, parentPort } = require('worker_threads'), fs = require('fs'), path = require('path'), os = require('os');
const src = (f) => require(path.join(__dirname, '..', 'src', f)), file = path.join(__dirname, '..', 'src', 'ml-plate.json');
const random = (s) => () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const lin = (u, a, b) => a + (b - a) * u, log = (u, a, b) => a * Math.pow(b / a, u);

function app() {
  global.FEMW = src('femcore.js'); global.FEMS = src('core3s.js'); global.FEM3 = src('core3d.js'); global.FEMHeat = src('heat.js');
  const X = global.FEMSX = src('models3s.js'), ML = src('mlplate.js'); ML.take(JSON.parse(fs.readFileSync(file, 'utf8')));
  return { X, ML };
}
/* a plate drawn at random from the range the model has learned; its Poisson's ratio from 0 to 0.45 */
function draw(X, R, u, level) {
  for (let q = 0; q < 5; q++) u();
  const b = log(u(), 0.3, 12), r = lin(u(), R.r[0], R.r[1]), a = b / r, nu = lin(u(), 0, 0.45), t = Math.max(1e-3, lin(u(), 0.002, R.tau[1])) * b * Math.sqrt((1 - nu) / 0.7), turned = u() < 0.5;
  const part = () => { const small = u() < 0.5, v = u(); return small ? log(v, R.part[0], 1) : lin(v, R.part[0], 1); }, lx = part(), ly = part(), x = (u() - 0.5) * (1 - lx), y = (u() - 0.5) * (1 - ly), A = turned ? b : a, B = turned ? a : b;
  const ex = X.build('mlplate', level, { a: A, b: B, x: x * A, y: y * B, lx: lx * A, ly: ly * B }), cfg = X.defaults(ex);
  ['Left edge', 'Right edge', 'Front edge', 'Back edge'].forEach((e) => { cfg.sup[e] = u() < 0.5 ? 'fix' : 'ss'; }); Object.assign(cfg.mats[0], { E: log(u(), 1e9, 4e11), nu, t }); cfg.loads[0].v = log(u(), 10, 1e6);
  return { ex, cfg };
}
/* in %: the largest movement, the largest stress, and the movement where the two are furthest apart, as a share of the largest */
function compare(X, ML, p) {
  const q = ML.ask(p.ex, p.cfg); if (!q.ok) throw new Error('outside the range: ' + q.why.join('; '));
  const s = X.run(p.ex, p.cfg), m = ML.result(p.ex, p.cfg, ML.predict(p.ex, q)); let far = 0; if (!s.ok) throw new Error(s.msg);
  for (let i = 2; i < s.U.length; i += 6) far = Math.max(far, Math.abs(s.U[i] - m.U[i]));
  return [100 * Math.abs(m.maxU / s.maxU - 1), 100 * Math.abs(m.maxVm / s.maxVm - 1), 100 * far / s.maxU];
}
module.exports = { app, draw, compare, random };

if (require.main === module && isMainThread) {
  const n = +process.argv[2] || 2000, seed = +process.argv[3] || 5, W = Math.max(1, Math.min(16, os.cpus().length)), all = [];
  Promise.all(Array.from({ length: W }, (_, w) => new Promise((done, fail) => new Worker(__filename, { workerData: { w, W, n, seed } }).on('error', fail).on('message', (m) => { all.push(...m); done(); })))).then(() => {
    const at = (k, p) => { const v = all.map((e) => e[k]).sort((a, b) => a - b); return +v[Math.min(n - 1, Math.floor(p * n))].toPrecision(2); }, row = (k) => [at(k, 0.5), at(k, 0.95), at(k, 1)];
    const d = JSON.parse(fs.readFileSync(file, 'utf8')); d.errors = { plates: n, seed, movement: row(0), stress: row(1), anywhere: row(2) };
    fs.writeFileSync(file, JSON.stringify(d) + '\n');
    ['movement', 'stress', 'anywhere'].forEach((k) => console.log({ movement: 'largest movement', stress: 'largest stress (von Mises)', anywhere: 'movement anywhere, as a share of the largest' }[k] + ': middle ' + d.errors[k][0] + ' %, 95 of 100 within ' + d.errors[k][1] + ' %, worst ' + d.errors[k][2] + ' %'));
  });
} else if (!isMainThread && workerData && workerData.W) {
  const { X, ML } = app(), { w, W, n, seed } = workerData, out = [];
  for (let i = w; i < n; i += W) out.push(compare(X, ML, draw(X, ML.model().range, random(Math.imul(seed, 1000003) + Math.imul(i, 7919)), 1)));
  parentPort.postMessage(out);
}
