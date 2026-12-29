// Tests the model of the ML Floater example as the app uses it, on floaters it has never seen, against the app's solver on the same mesh, and writes the errors into its file in src/.
//   node floater-check.js            400 floaters from the ranges it has learned, every value drawn at once, one in four at the ends of its ranges
//   node floater-check.js 100 9      another number, and another seed
//   node floater-check.js 400 2026 1  the model of the Normal mesh instead (2: Fine)
// The draft is drawn from all the app offers, and one floater in two is pushed too, by up to 3 MN from any side.
const { Worker, isMainThread, workerData, parentPort } = require('worker_threads'), fs = require('fs'), path = require('path'), os = require('os');
const D = require('./floater-data.js'), FILES = { 1: 'ml-floater-normal.json', 2: 'ml-floater.json' }, file = (level) => path.join(__dirname, '..', 'src', FILES[level]), NAMES = ['movement', 'stress', 'bars', 'anywhere', 'highest', 'rigid', 'spot'];
const TEXT = ['largest movement', 'largest stress in the plates (von Mises)', 'largest stress in the stiffeners and struts', 'movement anywhere, as a share of the largest', 'the highest 1 % of the plates\' stresses, on average', 'largest movement without the drift and tilt', 'stress at any one place of the plates, as a share of the largest'];
function app() { const a = D.app(); Object.keys(FILES).forEach((l) => { if (fs.existsSync(file(l))) a.ML.take(JSON.parse(fs.readFileSync(file(l), 'utf8'))); }); return a; }
/* a floater the model has not seen: the seeds are other ones than those of floater-data.js */
function draw(X, i, seed, level) {
  const u = D.random(Math.imul(seed + 5000, 1000003) + Math.imul(i, 7919)), p = D.draw(u, 0, 0.25), f = D.floater(X, p, level === undefined ? D.LEVEL : level), [a, b] = f.ex.water.range, e = u();
  f.cfg.draft = i % 4 === 0 ? 20 : e < 0.1 ? a : e > 0.9 ? b : a + (b - a) * u(); if (i % 2) { const t = 2 * Math.PI * u(); f.cfg.loads = [{ r: 'Centre column', k: 'f', v: 3e6 * u(), d: [Math.cos(t), Math.sin(t), 0] }]; }
  return Object.assign(f, { p });
}
/* in %, see TEXT */
function compare({ X, ML }, f) {
  const q = ML.ask(f.ex, f.cfg); if (!q.ok) throw new Error('outside the range: ' + q.why.join('; '));
  const s = X.run(f.ex, f.cfg), m = ML.result(f.ex, f.cfg, ML.predict(f.ex, q)), Xn = f.ex.model.X; if (!s.ok) throw new Error(s.msg);
  const far = (a, b) => { let v = 0; for (let i = 0; i < a.length; i += 6) v = Math.max(v, Math.hypot(a[i] - (b ? b[i] : 0), a[i + 1] - (b ? b[i + 1] : 0), a[i + 2] - (b ? b[i + 2] : 0))); return v; }, own = (U) => { const V = Float64Array.from(U); ML.addRigid(V, Xn, ML.bodyOf(Xn, V).map((v) => -v)); return V; };
  const high = (vm) => { const v = Float32Array.from(vm).sort(), n = Math.floor(v.length / 100); let t = 0; for (let i = v.length - n; i < v.length; i++) t += v[i]; return t / n; }, off = (a, b) => 100 * Math.abs(a / b - 1);
  return [off(m.maxU, s.maxU), off(m.maxVm, s.maxVm), off(X.barTop(f.ex, m), X.barTop(f.ex, s)), 100 * far(m.U, s.U) / s.maxU, off(high(m.vm), high(s.vm)), off(far(own(m.U)), far(own(s.U))), 100 * m.vm.reduce((t, v, i) => Math.max(t, Math.abs(v - s.vm[i]) || 0), 0) / s.maxVm];
}
module.exports = { app, draw, compare, FILES };

if (require.main === module && isMainThread) {
  const n = +process.argv[2] || 400, seed = +process.argv[3] || 2026, level = process.argv[4] === undefined ? D.LEVEL : +process.argv[4], W = Math.max(1, Math.min(16, os.cpus().length)), all = [];
  Promise.all(Array.from({ length: W }, (_, w) => new Promise((done, fail) => new Worker(__filename, { workerData: { w, W, check: n, seed, level } }).on('error', fail).on('message', (m) => { all.push(...m); done(); })))).then(() => {
    const at = (k, p) => { const v = all.map((e) => e.e[k]).sort((a, b) => a - b); return +v[Math.min(n - 1, Math.floor(p * n))].toPrecision(2); }, row = (k) => [at(k, 0.5), at(k, 0.95), at(k, 1)], d = JSON.parse(fs.readFileSync(file(level), 'utf8'));
    d.errors = { floaters: n, seed }; NAMES.forEach((k, i) => { d.errors[k] = row(i); console.log(TEXT[i] + ': middle ' + d.errors[k][0] + ' %, 95 of 100 within ' + d.errors[k][1] + ' %, worst ' + d.errors[k][2] + ' %'); });
    fs.writeFileSync(file(level), JSON.stringify(d) + '\n');
    all.sort((a, b) => b.e[1] - a.e[1]).slice(0, 5).forEach((q) => console.log('  largest stress errors: ' + q.e[1].toFixed(2) + ' % at ' + q.p.map((v) => +v.toPrecision(3)).join(', ') + ', draft ' + q.d.toFixed(1)));
  });
} else if (!isMainThread && workerData && workerData.check) {
  const a = app(), { w, W, check, seed, level } = workerData, out = [];
  for (let i = w; i < check; i += W) { const f = draw(a.X, i, seed, level); out.push({ e: compare(a, f), p: f.p, d: f.cfg.draft }); }
  parentPort.postMessage(out);
}
