// Times the model of the ML Floater example against the app's solver, on the same floaters drawn at random, one after the other on one processor.
//   node floater-time.js             30 floaters on the Fine mesh
//   node floater-time.js 40 1        another number, on Normal
const { app, draw } = require('./floater-check.js'), A = app(), { X, ML, F } = A, n = +process.argv[2] || 30, level = process.argv[3] === undefined ? 2 : +process.argv[3];
const ms = () => Number(process.hrtime.bigint()) / 1e6, middle = (v) => v.slice().sort((a, b) => a - b)[v.length >> 1], T = { build: [], solve: [], model: [], after: [] };
for (let i = 0; i < n + 5; i++) {
  const t = ms(), f = draw(X, i, 77, level), t0 = ms(), bc = X.conditions(f.ex, f.cfg), s = F.solve(f.ex.model, bc.fix, bc.F), t1 = ms(), U = ML.predict(f.ex, ML.ask(f.ex, f.cfg)), t2 = ms(); if (!s.ok) throw new Error(s.error);
  ML.result(f.ex, f.cfg, U); const t3 = ms(); if (i >= 5) { T.build.push(t0 - t); T.solve.push(t1 - t0); T.model.push(t2 - t1); T.after.push(t3 - t2); }   // the first five warm the engine up
}
const [b, s, m, a] = [T.build, T.solve, T.model, T.after].map(middle), sum = (v) => v.reduce((x, y) => x + y, 0) / 1000;
console.log(['', 'Normal, 6,174 nodes', 'Fine, 21,657 nodes'][level] + ': movements ' + s.toFixed(0) + ' ms by the solver, ' + m.toFixed(1) + ' ms by the model (' + (s / m).toFixed(0) + ' times faster); stresses ' + a.toFixed(0) + ' ms after either; a new mesh for another count, height or diameter ' + b.toFixed(0) + ' ms before either. ' + n + ' floaters, movements only: ' + sum(T.solve).toFixed(1) + ' s against ' + sum(T.model).toFixed(2) + ' s');
