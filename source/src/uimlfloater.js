/* FEM Sketch: the ML Floater example on the plates, shells and solids screen. The rows, the slider and the solver's check are those of uiml.js;
   here is what this example puts in them: eight values, each over the range the model (mlfloater.js) has learned. */
(function (T, BY) {
  'use strict';
  if (!T) return;
  var MOVE = [['n', 'Stiffeners across a pontoon'], ['hw', 'Height of the stiffeners'], ['D', 'Diameter of outer columns'], ['t1', 'Column plates, bulkheads'], ['t2', 'Pontoon plates'], ['t3', 'Ring and web frames'], ['E', 'Elastic modulus E'], ['draft', 'Draft']];
  var RANGE = { n: [9, 21], hw: [200, 420], D: [10, 15], t1: [0.020, 0.050], t2: [0.018, 0.045], t3: [0.012, 0.035], E: [70e9, 220e9] }, n3 = T.n3;
  function plate(k) { return /^t[123]$/.test(k) ? +k.charAt(1) - 1 : -1; }
  function span(k) { return k === 'draft' ? T.ex().water.range : RANGE[k]; }
  function value(k) { var c = T.cfg(), i = plate(k); return i >= 0 ? c.mats[i].t : k === 'E' ? c.mats[0].E : k === 'draft' ? c.draft : T.ex().opt[k]; }
  function put(k, v) {
    var c = T.cfg(), i = plate(k), o = {};
    if (i >= 0) c.mats[i].t = v; else if (k === 'E') c.mats.forEach(function (m) { m.E = v; }); else if (k === 'draft') c.draft = v; else { if (k === 'n') v = Math.round(v); if (v === T.ex().opt[k]) return; o[k] = v; T.X().nums(o); return; }
    T.X().changed(2);
  }
  function step(k, v, d) { return v + d * { n: 1, hw: 10, D: 0.25, t1: 0.001, t2: 0.001, t3: 0.001, E: 5e9, draft: 0.5 }[k]; }
  function text(k, v) { return k === 'n' ? String(Math.round(v)) : k === 'hw' ? n3(v) + ' mm' : plate(k) >= 0 ? n3(1000 * v) + ' mm' : k === 'E' ? n3(v / 1e9) + ' GPa' : n3(v) + ' m'; }

  /* ---------- the sheet with the details ---------- */
  function top(e, r) { return FEMSX.barTop(e, r); }
  function details(r, a) {
    var X = T.X(), M = FEMMLF.model(), h = '', q = a.q, tr = T.tr, e = T.ex(), L, E, d, R, ns, nt, nin, mesh, fine;
    if (!M) return '';
    if (a.out) return '<h3>The trained model</h3><p class="warn">' + T.outside(a.out) + '</p>';
    if (!a.ml) return '';
    d = a.fe && (a.diff || (a.diff = T.name(FEMMLF.less(e, T.cfg(), a.ml, a.fe), 'diff'))); L = M.learned; E = M.errors; R = M.range; ns = M.S.length; nt = M.T.length / 2; nin = M.W[0].rows; mesh = ['Coarse', 'Normal', 'Fine'][M.level]; fine = M.level === 2;
    h += '<h3>The trained model beside the solver, on the same mesh</h3><table>' + tr(['', 'Model', 'Solver', 'Diff.'], 'th') +
      tr(['Largest movement', X.fmtR(a.ml.maxU, 'u'), a.fe ? X.fmtR(a.fe.maxU, 'u') : '', a.fe ? T.pct(a.ml.maxU, a.fe.maxU) : '']) +
      tr(['Largest stress in the plates (von Mises)', X.fmtR(a.ml.maxVm, 's'), a.fe ? X.fmtR(a.fe.maxVm, 's') : '', a.fe ? T.pct(a.ml.maxVm, a.fe.maxVm) : '']) +
      tr(['Largest stress in the stiffeners and struts', X.fmtR(top(e, a.ml), 's'), a.fe ? X.fmtR(top(e, a.fe), 's') : '', a.fe ? T.pct(top(e, a.ml), top(e, a.fe)) : '']) +
      (a.fe && a.t ? tr(['Time to the movements', T.ms(a.t) + ' ms', T.ms(Math.max(1, a.fe.ms)) + ' ms', Math.max(1, Math.round(Math.max(1, a.fe.ms) / a.t)) + ' \u00d7 faster']) : '') + '</table>' +
      '<p>' + (d ? 'Nowhere on the floater are the two movements further apart than ' + n3(100 * d.maxU / a.fe.maxU) + ' % of the largest. ' : '') + 'The model learned from the ' + mesh + ' mesh, the one on the screen, so the difference is its own error and not that of a mesh. The stresses take as long after a prediction as after a solve: they are worked out from the movements in the same way.</p>';
    h += '<h3>What both of them leave to the mesh</h3><p>The inside is that of the drawing, with every part in it. On this mesh ' + (fine ? '15' : '7') + ' lines of beams run along a pontoon\u2019s deck' + (fine && e.opt.n === 15 ? ', one for each stiffener. With another number they share the steel and the stiffness of the stiffeners beside them. Against a mesh with a line for every stiffener that changes the largest movement of the pontoons by 2 % or less, for any number from 9 to 21.' : ' and carry its ' + e.opt.n + ' stiffeners, each line with its share of their steel and stiffness. ' + (fine ? 'Against a mesh with a line for every stiffener that changes the largest movement of the pontoons by 2 % or less, for any number from 9 to 21. With 15, as drawn, each has its own line.' : 'At Fine there are 15 lines, one for each stiffener of the drawing.')) + ' The plate has no node of its own between two lines, so it does not sag there; on Fine, one more line between each two lets the pontoons move 3 to 4 % more.</p><p>The largest stress of the plates sits at sharp corners, where it grows as the mesh gets finer: as drawn it is 127 MPa on Normal and 175 MPa on Fine. That of the stiffeners sits beside the end of a strut, at the top of an outer column: 667 and 813 MPa, more than common steel bears before it yields, which a linear calculation does not know. The model repeats what the solver finds on ' + mesh + ' and cannot be truer than that. ' + (fine ? 'On Normal the example uses another model, which learned from that mesh; on Coarse there is none.' : 'On Fine the example uses another model, which learned from that mesh; on Coarse there is none.') + '</p>';
    if (r.kind === 'fe') return h;
    function row(name, v, k) { return tr([name, text(k, v), text(k, R[k][0]) + ' to ' + text(k, R[k][1])]); }
    h += '<h3>What it was asked</h3><table>' + tr(['', 'This floater', 'It has learned'], 'th') + row('Stiffeners across a pontoon', q.p[0], 'n') + row('Height of their webs', q.p[1], 'hw') + row('Diameter of the outer columns', q.p[2], 'D') + row('Column plates and bulkheads', q.p[3], 't1') + row('Pontoon plates', q.p[4], 't2') + row('Ring and web frames', q.p[5], 't3') + row('Elastic modulus', q.p[6], 'E') +
      tr(['Draft', n3(q.draft) + ' m', 'any, exact']) + tr(['Level push on the centre column', n3(Math.hypot(q.F[0], q.F[1]) / 1e3) + ' kN', 'any, exact']) + '</table>' +
      '<p>Poisson\u2019s ratio stays at 0.3 and the density at 7,850 kg/m\u00b3. Outside this it gives no answer, because nothing says how wrong it would be there; Solve still works it out.</p>' +
      '<h3>How it works</h3><p>The loads of own weight, ballast and water are a straight line in the draft, and the answer grows with a push as the push does, so both are exact and were not learned. So is how the floater drifts, sinks and tilts as a rigid body: that follows from the balance of the loads and the springs. What is learned is its change of shape at the two ends of the draft and under a push, as a sum of ' + ns + ' shapes for weight and water and ' + nt + ' for the push:</p>' +
      '<p>E v = (1 − w) ∑ a<sub>k</sub> S<sub>k</sub> + w ∑ b<sub>k</sub> S<sub>k</sub> + P ∑ c<sub>k</sub> T<sub>k</sub>,   w = (draft − 7.5 m) / 27 m</p><p>The floater is three times the same part, so each shape is kept for one third of it. ' + FEMRef.link('mlf') + '</p>' +
      '<h3>The network</h3><table>' + tr(['Goes in', nin + ' numbers: the seven values, and which of the 13 counts of stiffeners it is']) + tr(['Hidden layers', M.b.length + ' of ' + L.hidden + ', with the smooth step SiLU, z / (1 + e<sup>−z</sup>)']) + tr(['Beside them', 'a straight path from the values, their squares and products']) + tr(['Comes out', (2 * ns + nt) + ' numbers: how much of each shape']) + tr(['Numbers learned', X.grp(L.numbers)]) +
      tr(['Learned from', X.grp(L.floaters) + ' floaters, ' + X.grp(L.solved - L.floaters) + ' more kept apart' + (L.corners ? '; ' + X.grp(L.corners) + ' of them all put every count of stiffeners at every corner of the other ranges' : '')]) + tr(['Made small', 'the square of the error, as a share of that floater’s own strains and movements']) + tr(['Training', 'Adam, ' + X.grp(L.steps) + ' steps of ' + L.batch + ' floaters, rate ' + L.rate + ' falling to 0 as half a cosine, ' + L.seconds + ' s on a computer']) + '</table>' +
      '<h3>How good it is</h3><p>The floaters were drawn at random over these ranges' + (L.corners ? ', with more at their corners,' : '') + ' and solved with this app’s own solver. The app only reads the result.' +
      (E ? ' On ' + X.grp(E.floaters) + ' more floaters it had never seen, with every value drawn at once and one in four at the ends of its ranges, the largest movement was off by ' + E.movement[0] + ' % in the middle of the list, by ' + E.movement[1] + ' % or less in 95 of 100, and by ' + E.movement[2] + ' % at worst. For the largest stress in the plates it was ' + E.stress[0] + ' %, ' + E.stress[1] + ' % and ' + E.stress[2] + ' %, and in the stiffeners and struts ' + E.bars[0] + ' %, ' + E.bars[1] + ' % and ' + E.bars[2] + ' %. Half of them were pushed, and there the drift is most of the movement; without drift and tilt the movement was off by ' + E.rigid[0] + ' %, ' + E.rigid[1] + ' % and ' + E.rigid[2] + ' %.' + (E.spot ? ' At any one place of the plates the stress is less exact than the largest one: the worst place of a floater is off by ' + E.spot[0] + ' % of the largest stress in the middle of the list, by ' + E.spot[1] + ' % or less in 95 of 100, and by ' + E.spot[2] + ' % at worst. Most of that is at small drafts, where weight and water nearly cancel and all stresses are small.' : '') : '') + '</p>' +
      '<p>Neither the model nor the solver shows buckling, waves or fatigue: both answer for small movements under loads at rest.</p>';
    return h;
  }
  BY.mlfloater = { engine: FEMMLF, file: function (l) { return ['', 'ml-floater-normal.json', 'ml-floater.json'][l]; }, page: function (l) { return ['', 'mlFloaterNormal', 'mlFloaterModel'][l]; }, move: MOVE, span: span, value: value, put: put, step: step, slow: true, text: text, details: details,
    idle: 'A trained model predicts this floater, and the solver checks it.' };
})(typeof FEMMLUI !== 'undefined' && FEMMLUI ? FEMMLUI.tools : null, typeof FEMMLUI !== 'undefined' && FEMMLUI ? FEMMLUI.BY : null);
