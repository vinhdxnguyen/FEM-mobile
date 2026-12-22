// The status box (src/meter.js): the time, memory and speed of a run, and the size of the mesh. What it says is held against the core's own
// memory and a count of the arithmetic by formula, and against the numbers of nodes, elements and unknowns that the solver gives back, for
// every example at every mesh, on all three screens, with the second thread and without it, and with both cores.
// usage: NODE_PATH=<folder with jsdom and @napi-rs/canvas>/node_modules node test-meter.js
const path = require('path'), { spawnSync } = require('child_process');
const src = (f) => require(path.join(__dirname, '..', 'src', f));
if (process.argv[2] === 'core') {   // a process of its own for each core
  if (process.argv[3] === 'plain') { const v = WebAssembly.validate; WebAssembly.validate = function (b) { return b.length < 64 ? false : v.call(WebAssembly, b); }; }
  const W = global.FEMW = src('femcore.js'); global.FEMDyn = src('dyn.js'); const F = global.FEMS = src('core3s.js'); global.FEM3 = src('core3d.js'); global.FEMHeat = src('heat.js'); const X = src('models3s.js'), out = { bytes: W.bytes().length };
  const held = () => W.x.memory.buffer.byteLength;
  let grew = 0; W.onGrow = () => { grew++; };
  out.first = held(); W.restart(); out.zero = W.meter();
  for (const [id, lv] of [['plate', 0], ['hole', 0], ['turbine', 0], ['plate', 0], ['hole', 1]]) {
    const ex = X.build(id, lv), cfg = X.defaults(ex), bc = X.conditions(ex, cfg), nm = id + ' ' + lv + (out[id + ' ' + lv] ? ' again' : '');
    const h0 = held(), g0 = grew; W.restart(); const t0 = performance.now(), r = F.solve(ex.model, bc.fix, bc.F), all = performance.now() - t0, q = W.meter();
    out[nm] = { ok: r.ok, h0, held: q.held, now: held(), most: q.most, ops: q.ops, ms: q.ms, all, grew: grew - g0, n: r.n };
  }
  console.log(JSON.stringify(out)); process.exit(0);
}
const HS = require('./harnessS'), H3 = require('./harness3d'), H2 = require('./harness'), FW = require('./fake-worker');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
async function until(fn, ms) { const t0 = Date.now(); while (Date.now() - t0 < (ms || 60000)) { if (fn()) return true; await new Promise((r) => setTimeout(r, 4)); } return false; }
const KEY = 'femmobile.meter', MB = 1e6;
const line = (t) => t.text('mRun'), meter = (t) => t.win.FEMMeter, last = (t) => meter(t).last();
const figure = (s) => +String(s).replace(/,/g, '');
/* the mesh line, read back into numbers: { beams, shells, cells, rods, nodes, unknowns } */
async function mesh(t) {
  await t.wait(45); const o = {}, s = t.text('mMesh').replace(/\u00a0/g, ' ');
  if (/^No mesh/.test(s)) return null;
  s.split(' · ').forEach((p) => { const q = p.split(' '); o[q[1].replace(/s$/, '')] = figure(q[0]); });
  return o;
}
const free = (fix) => { let n = 0; for (let i = 0; i < fix.length; i++) if (!fix[i]) n++; return n; };
const openS = (hash, mode, extra) => { let st = null; const t = HS.open(Object.assign({ hash: hash || '#plate', before: (w) => { if (mode !== 'none') st = FW.install(w, { mode }); } }, extra || {})); return { t, st }; };
const solveS = async (t) => { t.click('#bSSolve'); return until(() => !!t.ui().result && !t.api().busy()); };
const modesS = async (t) => { t.click('#bSModes'); return until(() => !!t.ui().modes && !t.api().busy()); };
/* the box after a run: its words, and that they are the figures measured */
function says(t, what, name, extra) {
  const r = last(t), s = line(t);
  ok(!!r && r.how === 'done' && s.indexOf(name + ' ') === 0 && /Memory peak [\d.]+ MB/.test(s) && (r.ms >= 20 ? /[\d.]+ GFLOP\/s$/.test(s) : /too short for a speed$/.test(s)), what + ': the box names the run and its figures', s + ' ' + JSON.stringify(r) + (extra || ''));
  if (!r) return;
  ok(r.time > 0 && r.ms <= r.time + 2 && r.mem > 1e6 && r.mem < 1.2e9, what + ': the arithmetic took no longer than the run', JSON.stringify(r));
  if (r.ms >= 20) ok(Math.abs(figure(s.match(/([\d.]+) GFLOP/)[1]) - r.ops / r.ms / 1e6) <= 0.051, what + ': the speed is the arithmetic over its time', s);
}

(async () => {
  /* ---------- A. the figures of the core, for both of them ---------- */
  {
    const run = (which) => { const r = spawnSync(process.execPath, [__filename, 'core', which], { encoding: 'utf8', maxBuffer: 1 << 26 }); if (r.status) throw new Error(r.stderr); return JSON.parse(r.stdout.trim().split('\n').pop()); };
    const A = run('vector'), B = run('plain');
    ok(A.bytes !== B.bytes, 'the two runs use different cores');
    for (const [nm, o] of [['with vectors', A], ['without', B]]) {
      ok(o.zero.ops === 0 && o.zero.ms === 0 && o.zero.held === o.first, 'the core ' + nm + ' starts from nothing', JSON.stringify(o.zero));
      for (const k of Object.keys(o)) {
        const q = o[k]; if (!q || q.ok === undefined) continue;
        ok(q.ok && q.held === q.now && q.held >= q.h0 && q.most <= q.held && q.most > 1e5, k + ', the core ' + nm + ': memory held and in use', JSON.stringify(q));
        ok((q.grew > 0) === (q.held > q.h0), k + ', the core ' + nm + ': it tells when it takes more', JSON.stringify(q));
        ok(q.ops > 0 && q.ms >= 0 && q.ms <= q.all + 1, k + ', the core ' + nm + ': the time of the arithmetic is part of the run', JSON.stringify(q));
      }
      ok(o['plate 0 again'].held === o['plate 0 again'].h0 && o['plate 0 again'].most < 0.5 * o['plate 0 again'].held && o['plate 0 again'].ops === o['plate 0'].ops, 'a small run after a large one takes nothing more and tells what it had in use, the core ' + nm, JSON.stringify(o['plate 0 again']));
    }
    for (const k of Object.keys(A)) if (A[k] && A[k].ops) ok(A[k].ops === B[k].ops, k + ': both cores count the same arithmetic', A[k].ops + ' ' + B[k].ops);
    /* a dense matrix, where the count is known: a Cholesky factor takes n³/3 + n²/2 + n/6 steps of arithmetic with its roots, and a solve 2n² */
    const W = src('femcore.js'); global.FEMW = W; const FEM = src('core.js');
    const model = (k) => ({ prims: [{ id: 1, kind: 'line', pts: [[0, 0], [k, 0]] }], supports: [{ id: 2, x: 0, y: 0, type: 'clamp' }], ploads: [{ id: 3, x: k, y: 0, fx: 0, fy: -10, m: 0 }], dloads: [], E: 210e9, A: 28.5e-4, I: 1943e-8, rho: 7850 });
    W.restart(); const r = FEM.solve(model(4)), q = W.meter(), z = FEM.meshSize(model(4));
    ok(r.ok && q.ops > 0, 'a sketch is counted too', JSON.stringify(q));
    ok(z.nNodes === r.nNodes && z.nElems === r.nElems && z.neq === r.neq && r.neq === 3 * r.nNodes - 3, 'and its size is known before it is solved', JSON.stringify(z));
    ok(FEM.meshSize(Object.assign(model(4), { prims: [] })) === null, 'an empty sketch has no size');
  }

  /* ---------- B. the 2D sketch ---------- */
  {
    let t = H2.open({}); await t.wait(40);
    ok(t.errors.length === 0 && !!meter(t), 'the page loads with the box', t.errors[0]);
    ok(!t.hidden('mLine') && t.hidden('bMeter') && t.doc.getElementById('swMeter').checked, 'the box shows at the start, its button does not');
    ok(/^No run yetSolver memory 1\.\d MB$/.test(line(t)), 'before the first run it says so, with the memory the solver holds', line(t));
    ok((await mesh(t)) === null, 'nothing drawn, no mesh', t.text('mMesh'));
    const size = async (nm) => {
      const m = await mesh(t), S = t.api().x.model(), z = t.win.FEM.meshSize(S), r = t.win.FEM.solve(S);
      ok(!!m && m.beam === z.nElems && m.node === z.nNodes && m.unknown === z.neq, nm + ': the mesh line is the mesh', JSON.stringify([m, z]));
      if (r.ok) ok(r.nElems === z.nElems && r.nNodes === z.nNodes && r.neq === z.neq, nm + ': and what Solve works on', JSON.stringify([z, r.nElems, r.nNodes, r.neq]));
      return m;
    };
    for (const id of Array.from(t.doc.querySelectorAll('#menu [data-ex]')).map((b) => b.getAttribute('data-ex'))) {
      t.api().example(id); await size('example ' + id);
      t.click('#bSolve'); ok(t.ui().mode === 'result', id + ' solves', t.text('toastText'));
      says(t, 'example ' + id, 'Solve');
      const m = await mesh(t); ok(m.beam === t.ui().result.nElems && m.node === t.ui().result.nNodes && m.unknown === t.ui().result.neq, id + ': the mesh of the result on show', JSON.stringify(m));
      t.click('#bModes'); await until(() => !!t.ui().modes); says(t, 'example ' + id, 'Modes');
      const k = await mesh(t); ok(k.beam === t.ui().modes.nElems && k.node === t.ui().modes.nNodes && k.unknown === t.ui().modes.neq && k.beam >= m.beam, id + ': the modes work on shorter beams, and the line follows', JSON.stringify([m, k]));
    }
    /* drawn by hand, changed, undone, brought back, cleared */
    t.api().example('cantilever'); const a = await size('cantilever');
    t.click('#tools [data-mode="draw"]'); t.strokeWorld(H2.wobble([[4, 0], [4, 2]], 0.02, 20)); await t.wait(20); t.clickText('#fitBtns', 'Straighten');
    const b = await size('one more member'); ok(b.beam > a.beam && b.node > a.node, 'a drawn member adds beams and nodes', JSON.stringify([a, b]));
    t.click('#bUndo'); const c = await size('undone'); ok(JSON.stringify(c) === JSON.stringify(a), 'Undo takes them away', JSON.stringify([a, c]));
    t.click('#bRedo'); const d = await size('redone'); ok(JSON.stringify(d) === JSON.stringify(b), 'Redo brings them back');
    t.api().cfg.sea = Object.assign({}, t.api().cfg.sea, { on: true, swl: 3, bed: -5 }); t.api().x.sync(); await size('under water');
    t.close();

    /* hidden and shown, on every screen, and kept */
    t = H2.open({}); await t.wait(40); let sized = 0; t.win.addEventListener('resize', () => { sized++; });
    t.click('#mLine'); ok(t.hidden('mLine') && !t.hidden('bMeter') && !t.doc.getElementById('swMeter').checked && sized === 1, 'a tap hides the box, shows its button and sizes the picture anew');
    ok(t.win.localStorage.getItem(KEY) === '0', 'the choice is kept');
    t.api().example('cantilever'); t.click('#bSolve'); ok(last(t) && last(t).how === 'done' && t.hidden('mLine'), 'a run is measured while the box is hidden');
    t.click('#b3Open'); await t.wait(60); ok(t.doc.getElementById('app').classList.contains('m3d') && t.hidden('mLine') && !t.hidden('bMeter'), 'it stays hidden on the next screen');
    t.click('#bMeter'); await t.wait(45); ok(!t.hidden('mLine') && t.hidden('bMeter') && /^Solve /.test(line(t)) && t.win.localStorage.getItem(KEY) === '1', 'the button brings it back with the last run', line(t));
    const sw = t.doc.getElementById('swMeter'); sw.checked = false; sw.dispatchEvent(new t.win.Event('change', { bubbles: true })); ok(t.hidden('mLine') && !t.hidden('bMeter'), 'the switch in the menu does the same');
    ok(t.errors.length === 0, 'no errors on the way', t.errors[0]); t.close();
    t = H2.open({ storage: { [KEY]: '0' } }); await t.wait(40); ok(t.hidden('mLine') && !t.hidden('bMeter'), 'the next visit starts with the box hidden'); t.close();
    t = H2.open({ before: (w) => { Object.defineProperty(w, 'localStorage', { get() { throw new Error('off'); } }); } }); await t.wait(40);
    t.click('#mLine'); ok(t.hidden('mLine'), 'and it works where nothing can be kept', t.errors[0]); t.close();
  }

  /* ---------- C. the run in time of a sketch, on the page's thread ---------- */
  {
    const t = H2.open({}); await t.wait(40); t.api().example('cantilever'); t.click('#bSolve');
    t.click('#bTime'); await t.wait(20); t.click('#tmRun');
    ok(await until(() => t.win.FEMTime.run() && t.win.FEMTime.run().done), 'a sketch runs in time'); says(t, 'a sketch in time', 'In time');
    t.click('#bTime'); await t.wait(20); t.setInput('tmLen', 4000, 'change'); t.click('#tmRun'); await until(() => t.win.FEMTime.run() && t.win.FEMTime.run().run.step() > 5);
    ok(/^In time /.test(line(t)) && /Memory [\d.…]+/.test(line(t)) && t.doc.getElementById('meter').classList.contains('busy'), 'the box is live while it goes', line(t));
    if (!t.win.FEMTime.run().done) { t.click('#tClose'); ok(last(t).how === 'stopped' && /^Stopped at /.test(line(t)) && !t.doc.getElementById('meter').classList.contains('busy'), 'Stop is told', line(t)); }
    ok(t.errors.length === 0, 'no errors', t.errors[0]); t.close();
  }

  /* ---------- D. the 3D floater of beams ---------- */
  for (const mode of ['none', 'ok']) {
    let st = null; const nm = mode === 'ok' ? 'floater, second thread: ' : 'floater: ', t = H3.open({ before: (w) => { if (mode === 'ok') st = FW.install(w, {}); } }); await t.wait(40);
    t.click('#b3Open'); await t.wait(120); let m = await mesh(t); const M = t.api().model();
    ok(m.beam === M.elems.length && m.node === M.nodes.length && m.unknown === 6 * M.nodes.length, nm + 'the mesh, free on springs', JSON.stringify(m));
    t.click('#b3Solve'); await until(() => !!t.ui().result); says(t, nm + 'solve', 'Solve'); m = await mesh(t);
    ok(m.unknown === t.ui().result.nFree || t.ui().result.nFree === undefined, nm + 'as many unknowns as Solve had', m.unknown + ' ' + t.ui().result.nFree);
    t.click('#b3Modes'); ok(await until(() => !!t.ui().modes && t.ui().mode === 'modes'), nm + 'modes come'); says(t, nm + 'modes', 'Modes');
    const k = await mesh(t), z = t.ui().modes.size3; ok(k.beam === z.nElems && k.node === z.nNodes && k.unknown === z.nFree && k.beam > m.beam, nm + 'the modes work on finer struts, and the line follows', JSON.stringify([m, k]));
    if (mode === 'ok') ok(st.made === 1 && last(t).near === undefined, nm + 'the worker told of them');
    ok(t.errors.length === 0, nm + 'no errors', t.errors[0]); if (st) st.closeAll(); t.close();
  }

  /* ---------- E. plates, shells and solids: every example, every mesh, every choice of parts ---------- */
  {
    const { t, st } = openS('#plate', 'ok'); await t.wait(40); const X = t.win.FEMSX, F = t.win.FEMS;
    for (const it of X.LIST) {
      const sets = [{}]; (it.opts || []).forEach((o) => o.choices.forEach((c) => { sets.push({ [o.key]: c[0] }); }));
      t.api().pick(it.id);
      for (const s of sets) for (const lv of [0, 1, 2]) {
        if (Object.keys(s).length && lv === 2) continue;
        t.api().level(lv); Object.keys(s).forEach((k) => t.api().option(k, s[k]));
        const m = await mesh(t), ex = t.ex(), md = ex.model, nm = it.id + ' ' + JSON.stringify(s) + ' mesh ' + lv + ': ', ln = md.lines || [];
        const shell = ex.kind === 'shell', main = md.conn.length / (shell ? 4 : 8);
        ok(m.node === md.X.length / 3, nm + 'nodes', JSON.stringify(m));
        ok(m.unknown === free(X.conditions(ex, t.cfg(), true).fix), nm + 'unknowns', JSON.stringify(m));
        ok((m.shell || 0) === (shell ? main : 0) && (m.cell || 0) === (shell ? F.nSolids(md) : main), nm + 'shells and cells', JSON.stringify([m, main, F.nSolids(md)]));
        ok((m.beam || 0) === ln.filter((l) => l.kind === 'beam').length && (m.rod || 0) === ln.filter((l) => l.kind === 'rod').length, nm + 'beams and rods', JSON.stringify(m));
        const info = t.text('meshSInfo').replace(/,(?=\d{3})/g, '');   // the count in Parameters
        ok(info.indexOf(m.node + ' nodes, ' + m.unknown + ' unknowns') > 0, nm + 'the same as in Parameters', info + JSON.stringify(m));
      }
    }
    /* what the solver gives back has the same size */
    for (const [id, lv] of [['plate', 1], ['hole', 0], ['turbine', 0], ['hull', 0], ['pipe', 0]]) {
      t.api().pick(id); t.api().level(lv); await solveS(t); const m = await mesh(t), r = t.ui().result;
      const tied = (t.ex().model.lines || []).some((l) => l.kind === 'link');   // stiff links tie nodes together inside the solver, which then needs fewer
      ok(m.unknown === free(r.fix) && (tied ? r.n < m.unknown : r.n === m.unknown), id + ': as many unknowns as the solver was given', m.unknown + ' ' + r.n); says(t, id + ' on the second thread', 'Solve');
    }
    t.api().pick('plate'); t.api().level(1); const m0 = await mesh(t); t.api().setMode('support'); const name = Object.keys(t.cfg().sup)[0]; delete t.cfg().sup[name]; t.api().changed(2); t.api().x.sync(); const m1 = await mesh(t);
    ok(m1.unknown > m0.unknown && m1.node === m0.node, 'a support taken away frees unknowns, and the line follows', JSON.stringify([m0, m1]));
    ok(t.errors.length === 0, 'no errors on the way', t.errors[0]); st.closeAll(); t.close();
  }

  /* ---------- the mesh line on narrow and wide screens: full numbers, thousands, or two lines ---------- */
  {
    let room = 1000; const { t } = openS('#turbine', 'none', { before: (w) => {
      Object.defineProperty(w.HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return this.id === 'mMesh' ? room : 0; } });
      Object.defineProperty(w.HTMLElement.prototype, 'scrollWidth', { configurable: true, get() { return this.id === 'mMesh' ? Math.max(room, this.textContent.length * 5) : 0; } }); } });
    await t.wait(60); t.api().level(1); const see = async (w) => { room = w; t.win.dispatchEvent(new t.win.Event('resize')); await t.wait(45); return [t.text('mMesh').replace(/\u00a0/g, ' '), t.doc.getElementById('mMesh').className]; };
    const m = await mesh(t), names = ['shell', 'beam', 'cell', 'node', 'unknown'], put = (f) => names.map((k) => f(m[k]) + ' ' + k + 's').join(' · ');
    const k1 = (v) => (v < 1000 ? '' + v : v < 99950 ? (v / 1000).toFixed(1) + 'k' : Math.round(v / 1000) + 'k'), k0 = (v) => (v < 9950 ? k1(v) : Math.round(v / 1000) + 'k');
    const full = put((v) => v.toLocaleString('en-US')), a = await see(1000), n = full.length * 5; ok(names.every((k) => m[k] > 0) && m.shell > 1000 && m.unknown > 10000, 'the turbine has shells, beams and cells', JSON.stringify(m));
    ok(a[0] === full && a[1] === '', 'the turbine, with room', a.join());
    const b = await see(n - 1); ok(b[0] === put(k1) && b[1] === '', 'with a little less, in thousands', b.join());
    const c = await see(b[0].length * 5 - 1); ok(c[0] === put(k0) && c[1] === '', 'with less again, without the decimal', c.join());
    const d = await see(100); ok(d[0] === full && d[1] === 'two', 'with none, in full on two lines', d.join());
    const e = await see(1000); ok(e[0] === full && e[1] === '', 'and back', e.join()); ok(meter(t).meshText().replace(/\u00a0/g, ' ') === full, 'the full numbers stay known'); t.close();
  }

  /* ---------- F. live on the second thread: memory as it grows, stop, a second run, the memory given back ---------- */
  {
    const { t, st } = openS('#turbine', 'ok'); await t.wait(40); t.api().level(1); await t.wait(30);
    const seen = []; let words = new Set(); t.click('#bSSolve');
    ok(await until(() => { const q = meter(t).now().run; if (q) { if (q.mem && q.mem !== seen[seen.length - 1]) seen.push(q.mem); words.add(line(t).replace(/[\d.]+/g, '#')); } return !!t.ui().result && !t.api().busy(); }), 'the turbine solves');
    ok(seen.length >= 4 && seen.every((v, i) => !i || v > seen[i - 1]) && seen[0] < 0.5 * seen[seen.length - 1], 'its memory is seen to grow while it solves', seen.map((v) => (v / MB).toFixed(1)).join(' '));
    ok(last(t).mem >= seen[seen.length - 1] && last(t).mem > 60 * MB, 'and the peak is the last of it', last(t).mem / MB);
    ok(Array.from(words).some((w) => /^Solve # s?m?s?.*Memory # MB/.test(w) && !/peak/.test(w)), 'the box said so on the way', Array.from(words).join(' | '));
    says(t, 'turbine on the second thread', 'Solve');
    const nowTxt = () => t.text('mNow'); ok(meter(t).now().worker === 0 && /^Right now the solver holds 1\.\d MB\. Last run: Solve/.test(nowTxt()), 'after a large run the memory is given back', nowTxt());
    const big = last(t).mem; await modesS(t); says(t, 'its modes', 'Modes'); ok(last(t).mem > big, 'the modes take more than the solve', last(t).mem / MB + ' ' + big / MB);
    /* stopped */
    t.click('#bSSolve'); if (!t.api().busy()) { t.api().changed(1); t.click('#bSSolve'); }
    await until(() => meter(t).now().run && meter(t).now().run.mem > 5 * MB); t.click('#bSStop'); await t.wait(20);
    ok(last(t).how === 'stopped' && /^Stopped at /.test(line(t)) && /Memory peak/.test(line(t)) && !meter(t).now().run, 'a stopped run says so', line(t));
    /* a worker that lives on: a small run in the memory of an earlier one tells what it had in use, not what the earlier one took */
    t.win.FEMBG.tune({ keep: 1e12 }); await solveS(t); const kept = last(t).mem;
    t.api().pick('plate'); t.api().level(0); await solveS(t);
    ok(st.live.size === 1 && meter(t).now().worker >= kept && last(t).mem < 0.2 * kept, 'a small run in a worker that held more shows its own memory', JSON.stringify([kept, last(t).mem, meter(t).now().worker]));
    ok(new RegExp('^Right now the solver holds ' + Math.round((meter(t).now().worker + meter(t).now().page) / MB) + ' MB').test(nowTxt()), 'and the menu says what is held', nowTxt());
    ok(t.errors.length === 0, 'no errors', t.errors[0]); st.closeAll(); t.close();
  }

  /* ---------- G. heat and runs in time, with the second thread, without one, and with the older core ---------- */
  for (const mode of ['ok', 'throw', 'silent', 'older']) {
    const nm = mode + ': ', older = mode === 'older' ? (w) => { FW.install(w, { mode: 'throw' }); w.WebAssembly.validate = () => false; } : null;
    const { t, st } = older ? openS('#plate', 'none', { before: older }) : openS('#plate', mode); await t.wait(40);
    if (mode === 'silent') t.win.FEMBG.tune({ start: 60 });
    ok(t.win.FEMCORE_SIMD === (mode !== 'older'), nm + 'the core meant');
    await solveS(t); says(t, nm + 'solve', 'Solve'); if (mode !== 'ok') ok(last(t).near === true, nm + 'measured on the page');
    await modesS(t); says(t, nm + 'modes', 'Modes');
    await solveS(t); t.click('#bSTime'); await t.wait(20); t.click('#tmRun'); const T = () => t.win.FEMTime.run();
    ok(await until(() => T() && T().done), nm + 'the plate runs in time'); says(t, nm + 'in time', 'In time'); t.click('#tClose'); await t.wait(10);
    ok(last(t).how === 'done', nm + 'closing a finished run changes nothing', line(t));
    const m0 = await mesh(t); t.click('#bSHeat'); await t.wait(10); t.tapRegion('Left edge'); t.click('#kindH [data-hk="T"]'); await t.wait(10); const mh = await mesh(t), fr = free(t.win.FEMSX.heatBC(t.ex(), t.cfg()).hc.fix);
    ok(mh.unknown === fr && mh.unknown < m0.unknown && mh.node === m0.node, nm + 'in the heat tool the unknowns are temperatures', JSON.stringify([m0, mh, fr]));
    t.click('#bHSolve'); ok(await until(() => t.ui().result && t.ui().result.heat && !t.api().busy()), nm + 'heat solves'); says(t, nm + 'heat', 'Heat');
    t.click('#bHTime2'); await until(() => !t.doc.getElementById('htRun').disabled); t.click('#htRun'); const H = () => t.win.FEMHeatUI.run();
    ok(await until(() => H() && H().done), nm + 'heat runs in time'); says(t, nm + 'heat in time', 'Heat in time');
    ok(t.errors.filter((e) => !/Solving stays on the page/.test(e)).length === 0, nm + 'no errors', t.errors[0]); if (st) st.closeAll(); t.close();
  }

  /* ---------- H. a run that gives no answer ---------- */
  {
    const t = H2.open({}); await t.wait(40); t.api().example('cantilever'); t.click('#bSolve'); const was = last(t), w = line(t);
    t.S().supports.length = 0; t.api().x.solve(); ok(last(t) === was && line(t) === w && !meter(t).now().run, 'a sketch that is turned down before any work is no run: the box keeps the last one', line(t));
    t.win.FEMMeter.start('solve'); t.win.FEM.solve(Object.assign(t.api().x.model(), { supports: [{ id: 9, x: 0, y: 0, type: 'clamp' }] })); t.win.FEMMeter.stop('failed');
    ok(last(t).how === 'failed' && /^Solve failed at /.test(line(t)), 'a run that breaks off after some work says so', line(t)); t.close();
  }
  for (const mode of ['ok', 'none']) {
    const { t, st } = openS('#plate', mode); await t.wait(40); t.api().level(0);
    Object.keys(t.cfg().sup).forEach((k) => delete t.cfg().sup[k]); Object.keys(t.cfg().psup || {}).forEach((k) => delete t.cfg().psup[k]); t.api().changed(2);
    t.click('#bSSolve'); await until(() => !t.api().busy()); await t.wait(20);
    ok(!meter(t).now().run && !t.ui().result && /failed at|^No run yet/.test(line(t)), (mode === 'ok' ? 'second thread' : 'page') + ': a plate held nowhere leaves no run going', line(t) + ' ' + t.text('toastS'));
    if (st) st.closeAll(); t.close();
  }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
