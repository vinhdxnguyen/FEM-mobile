// Times the model of the ML Plate example against the app's solver, on the same plates drawn at random, one after the other on one processor.
//   node plate-time.js             200 plates on each of the three meshes
//   node plate-time.js 1000 1      1,000 plates on mesh 1 (0 Coarse, 1 Normal, 2 Fine)
const { app, draw, random } = require('./plate-check.js'), { X, ML } = app(), n = +process.argv[2] || 200, only = process.argv[3], F = global.FEMS;
const ms = () => Number(process.hrtime.bigint()) / 1e6, middle = (v) => v.sort((a, b) => a - b)[v.length >> 1];
for (const level of only === undefined ? [0, 1, 2] : [+only]) {
  const plates = Array.from({ length: n + 10 }, (_, i) => draw(X, ML.model().range, random(Math.imul(77, 1000003) + Math.imul(i, 7919)), level)), fe = [], ml = [], st = []; let all = 0;
  plates.forEach((p, i) => {
    const t0 = ms(), bc = X.conditions(p.ex, p.cfg), s = F.solve(p.ex.model, bc.fix, bc.F), t1 = ms(), U = ML.predict(p.ex, ML.ask(p.ex, p.cfg)), t2 = ms(); if (!s.ok) throw new Error(s.error);
    ML.result(p.ex, p.cfg, U); const t3 = ms(); if (i >= 10) { fe.push(t1 - t0); ml.push(t2 - t1); st.push(t3 - t2); all += t1 - t0; }   // the first ten warm the engine up
  });
  const sum = (v) => v.reduce((a, b) => a + b, 0), a = middle(fe.slice()), b = middle(ml.slice()), c = middle(st.slice());
  console.log(['Coarse', 'Normal', 'Fine'][level] + ', ' + plates[0].ex.model.X.length * 2 + ' unknowns: movements ' + a.toFixed(1) + ' ms by the solver, ' + b.toFixed(2) + ' ms by the model (' + (a / b).toFixed(0) + ' times faster); stresses ' + c.toFixed(1) + ' ms after either, so with them ' + ((a + c) / (b + c)).toFixed(1) + ' times. ' + n + ' plates, movements only: ' + (sum(fe) / 1000).toFixed(1) + ' s against ' + (sum(ml) / 1000).toFixed(2) + ' s');
}
