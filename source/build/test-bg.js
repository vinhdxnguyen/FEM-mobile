// Solving on a second thread (src/bg.js): the worker gives exactly the numbers the page's own thread gives, for every plate,
// shell and solid example at every mesh and for the floater's vibration modes; the page's thread stays free while it works;
// a job can be stopped; memory is handed over, not copied, and given back after a large job; and where a worker cannot be
// started, or never answers, the page solves on its own thread as before.
// jsdom has no Worker, so fake-worker.js puts one in that runs the worker's script on a real second thread.
// usage: NODE_PATH=<folder with jsdom and @napi-rs/canvas>/node_modules node test-bg.js
const HS = require('./harnessS'), H3 = require('./harness3d'), FW = require('./fake-worker');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
async function until(fn, ms) { const t0 = Date.now(); while (Date.now() - t0 < (ms || 30000)) { if (fn()) return true; await new Promise((r) => setTimeout(r, 4)); } return false; }
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const toast = (t) => { const e = t.doc.getElementById('toastS'); return e.hidden ? '' : e.textContent; };
function same(a, b) { if (!a || !b || a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return false; return true; }
function single(a, b) { return !!a && !!b && a.BYTES_PER_ELEMENT === 4 && b.BYTES_PER_ELEMENT === 8 && same(a, Float32Array.from(b)); }   // the screen holds the shapes of modes in single precision
function openS(hash, mode, extra) { let st = null; const t = HS.open(Object.assign({ hash: hash || '#plate', before: (w) => { st = FW.install(w, { mode }); } }, extra || {})); return { t, st }; }
const all = [];
/* the longest time the page's thread went without getting a turn while `during` was pending */
async function longestPause(during) {
  let last = Date.now(), worst = 0; const iv = setInterval(() => { const now = Date.now(); worst = Math.max(worst, now - last); last = now; }, 2);
  await during(); clearInterval(iv); return worst;
}

const IDS = ['plate', 'panel', 'roof', 'tank', 'box', 'blade', 'tower', 'rotor', 'turbine', 'hull', 'beam', 'hole', 'pipe'];

(async () => {
  /* ---------- the page: the calculation code is there once, in named script elements ---------- */
  {
    const { t, st } = openS('#plate'); all.push(st); await t.wait(20);
    const w = t.win, ids = ['femCoreA', 'femCoreB', 'femCoreC'];
    ok(ids.every((id) => { const e = t.doc.getElementById(id); return e && e.tagName === 'SCRIPT' && e.textContent.length > 1000; }), 'the calculation scripts have their own named elements');
    ok(!!w.FEMBG && w.FEMBG.can() && !w.FEMBG.info().alive, 'the second thread is there to use, and none is started before it is needed');
    ok(!!w.FEMW.mod && w.FEMW.bytes().length > 100000, 'the compiled core can be handed to a worker');
    t.click('#bSSolve');
    ok(t.api().busy() && /^Solving [\d,]+ unknowns\.\.\./.test(toast(t)) && !!t.doc.getElementById('bSStop'), 'Solve says it is working and offers Stop', toast(t));
    ok(await until(() => !!t.ui().result && !t.api().busy()), 'the worker solves');
    ok(st.made === 1 && st.sources[0].indexOf('FEMCORE_WASM=') < 0 && st.sources[0].length < 250000, 'the worker is started from the page\'s own text, without a second copy of the core', st.sources[0] && st.sources[0].length);
    ok(st.posted[0].t === 'core' && st.posted[1].kind === 'solveS' && st.posted[1].hasModel && st.posted[1].tr === 2, 'the core goes first, then the job with its arrays handed over', JSON.stringify(st.posted));
    ok(t.ui().mode === 'result' && toast(t) === '' && t.errors.length === 0, 'the result shows and the message goes', toast(t) + t.errors);
    t.close();
  }

  /* ---------- every example at every mesh: the worker's numbers are the page's numbers, bit for bit ---------- */
  {
    const { t, st } = openS('#plate'); all.push(st); await t.wait(20);
    const api = t.api(), w = t.win;
    let jobs = 0;
    for (const id of IDS) {
      api.pick(id);
      for (let lv = 0; lv <= 2; lv++) {
        api.level(lv); await t.wait(5);
        const nm = id + ' mesh ' + lv + ': ';
        if (api.busy()) await until(() => !api.busy());
        t.click('#bSSolve');
        ok(await until(() => !!t.ui().result && !api.busy()), nm + 'solves on the worker'); jobs++;
        const a = t.ui().result, b = w.FEMSX.run(t.ex(), t.cfg());
        ok(b.ok && same(a.U, b.U) && same(a.R, b.R), nm + 'movements and reactions are the same');
        ok(same(a.F, b.F) && same(a.fix, b.fix) && same(a.load, b.load) && a.gross === b.gross && same(a.react, b.react), nm + 'loads, supports and totals are the same');
        ok(a.maxU === b.maxU && a.maxUAt === b.maxUAt && a.maxVm === b.maxVm && a.maxVmAt === b.maxVmAt && same(a.vm, b.vm), nm + 'largest movement and stress are the same', a.maxU + ' ' + b.maxU);
        ok(a.rec.blocks.length === b.rec.blocks.length && a.rec.blocks.every((v, i) => same(v, b.rec.blocks[i])) && (a.rec.nodal ? same(a.rec.nodal, b.rec.nodal) : !b.rec.nodal), nm + 'stresses at the nodes are the same');
        ok(same(a.field.get('xx', 1).v, b.field.get('xx', 1).v) && same(a.field.get('p1', 1).v, b.field.get('p1', 1).v), nm + 'stress components are the same');
        ok(a.checks.length === b.checks.length && a.checks.every((c, i) => c.label === b.checks[i].label && Object.is(c.fe, b.checks[i].fe) && Object.is(c.ref, b.checks[i].ref)), nm + 'the checks against theory are the same');
        ok(a.n === b.n && a.solver === b.solver && a.residual === b.residual && a.nd === b.nd, nm + 'same solver, size and residual', a.solver + ' ' + a.n);
        if (lv === 2 && id !== 'tank' && id !== 'hole') continue;   // the modes of two of the finest meshes are enough
        t.click('#bSModes');
        ok(api.busy() && /^Working out the vibration modes\.\.\./.test(toast(t)), nm + 'Modes says it is working', toast(t));
        ok(await until(() => !!t.ui().modes && !api.busy()), nm + 'modes come from the worker'); jobs++;
        const ma = t.ui().modes, want = ma.worked, mb = w.FEMSX.runModes(t.ex(), t.cfg(), want), lb = mb.modes.filter((q) => !q.rigid).slice(0, ma.list.length);   // a body on springs is asked for six more than it shows
        ok(ma.list.length === lb.length && ma.list.every((q, i) => q.f === lb[i].f && q.lam === lb[i].lam && q.peak === lb[i].peak && q.mgen === lb[i].mgen && single(q.shape, lb[i].shape)), nm + 'frequencies and shapes are the same', ma.list.length + ' ' + lb.length);
        ok(ma.mass === mb.mass && ma.converged === mb.converged && ma.n === mb.n && JSON.stringify(ma.refs) === JSON.stringify(mb.refs), nm + 'mass and reference values are the same');
      }
    }
    ok(t.errors.length === 0, 'no errors on the way', t.errors);
    ok(st.made - st.ended === 1 && st.made <= jobs / 3, 'a worker is used again for the next job, and replaced only after a job that took much memory', st.made + ' made for ' + jobs + ' jobs');
    /* the model's arrays cross only when they changed */
    const sends = st.posted.filter((p) => p.t === 'job'), withModel = sends.filter((p) => p.hasModel).length;
    ok(sends.length === jobs && withModel >= 3 * IDS.length && withModel <= 3 * IDS.length + st.made - 1, 'the model is sent once for each mesh (and to a new worker), not once for each job', withModel + ' of ' + sends.length);
    w.FEMBG.tune({ keep: 1e12 });
    api.pick('plate'); api.level(1); await t.wait(5); t.click('#bSSolve'); await until(() => !!t.ui().result && !api.busy());
    api.changed(1); t.click('#bSSolve'); await until(() => !!t.ui().result && !api.busy());
    ok(!st.posted[st.posted.length - 1].hasModel, 'a change of load sends no model again');
    const E0 = t.cfg().mats[0].E; t.cfg().mats[0].E = E0 * 2; api.changed(2); t.click('#bSSolve'); await until(() => !!t.ui().result && !api.busy());
    const half = t.ui().result, ref = w.FEMSX.run(t.ex(), t.cfg());
    ok(st.posted[st.posted.length - 1].hasModel && same(half.U, ref.U), 'a change of material is taken up by the worker');
    ok(w.FEMW.x.memory.buffer.byteLength > 0, 'the page keeps its own small core');
    t.close();
  }

  /* ---------- stopping, and a change while it works ---------- */
  {
    const { t, st } = openS('#tank'); all.push(st); await t.wait(20);
    const api = t.api();
    api.level(2); await t.wait(5);
    t.click('#bSModes'); await t.wait(40);
    ok(api.busy() && !!t.doc.getElementById('bSStop'), 'a long job is under way with Stop on show');
    const t0 = Date.now(); t.click('#bSStop');
    ok(!api.busy() && Date.now() - t0 < 50 && /stopped/.test(toast(t)), 'Stop ends it at once and says so', toast(t));
    ok(st.ended === 1 && !t.win.FEMBG.info().alive, 'the worker is ended, which gives its memory back');
    await t.wait(1500); ok(!t.ui().modes && !api.busy(), 'nothing arrives afterwards');
    t.click('#bSSolve'); ok(await until(() => !!t.ui().result && !api.busy()) && st.made === 2, 'the next job starts a new worker and solves', st.made);
    await t.wait(30); const e0 = st.ended;
    t.click('#bSModes'); await t.wait(30); api.changed(2);
    ok(!api.busy() && toast(t) === '' && st.ended === e0 + 1, 'a change of the model stops the modes under way', st.ended - e0);
    t.click('#bSModes'); await t.wait(30); t.click('#bSSolve');
    ok(await until(() => !!t.ui().result && !api.busy()) && !t.ui().modes, 'Solve during Modes stops the modes and solves');
    t.click('#bSModes'); await t.wait(30); api.changed(1);
    ok(api.busy(), 'a change of load leaves the modes running');
    ok(await until(() => !!t.ui().modes && !api.busy()), 'and they arrive');
    t.click('#bSSolve'); await t.wait(1); t.click('#bSBack'); await t.wait(300);
    ok(!t.ui().on && !api.busy() && !t.ui().result && !t.win.FEMBG.busy(), 'leaving the screen stops the work');
    ok(t.errors.length === 0, 'no errors', t.errors);
    t.close();
  }

  /* ---------- progress, and the page's thread stays free: a medium-size plate, driven directly ---------- */
  {
    const { t, st } = openS('#plate'); all.push(st); await t.wait(20);
    const w = t.win, BG = w.FEMBG, F = w.FEMS;
    const steel = { E: 210e9, nu: 0.3, t: 0.01, rho: 7850 };
    function plate(n) {   // 2 m square plate, edges clamped, pressure on the inside nodes (as in test-solvers.js)
      const X = [], conn = [], id = (i, j) => j * (n + 1) + i;
      for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) X.push(2 * i / n, 2 * j / n, 0);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) conn.push(id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1));
      const nn = X.length / 3, fix = new Uint8Array(nn * 6), f = new Float64Array(nn * 6);
      for (let q = 0; q < nn; q++) { const x = X[3 * q], y = X[3 * q + 1]; if (x === 0 || y === 0 || Math.abs(y - 2) < 1e-12 || Math.abs(x - 2) < 1e-12) fix.fill(1, 6 * q, 6 * q + 6); else f[6 * q + 2] = -100; }
      return { m: { kind: 'shell', X: Float64Array.from(X), conn: Int32Array.from(conn), emat: new Uint8Array(conn.length / 4), mat: [steel] }, fix, f };
    }
    const job = (msg, tr) => new Promise((res) => { const prog = []; const h = BG.run(() => ({ m: msg, tr }), (err, r, x) => res({ err, r, x, prog }), (p) => prog.push(p)); if (!h) res({ err: { none: true }, prog }); });
    for (const n of [60, 96]) {
      const p = plate(n), nm = 'plate ' + n + ' x ' + n + ': ';
      const fix2 = p.fix.slice(), f2 = p.f.slice();
      let out = null;
      const before = w.FEMW.x.memory.buffer.byteLength;
      const pauseBg = await longestPause(async () => { out = await job({ kind: 'solveS', model: { kind: 'shell', X: p.m.X, conn: p.m.conn, emat: p.m.emat }, mat: p.m.mat, fix: fix2, F: f2, g: null }, [fix2.buffer, f2.buffer]); });
      ok(!out.err && out.r.res.ok, nm + 'solves on the worker', out.err && JSON.stringify(out.err));
      ok(fix2.length === 0 && f2.length === 0 && out.r.fix.length === p.fix.length && same(out.r.F, p.f), nm + 'the arrays were handed over and came back, not copied');
      ok(w.FEMW.x.memory.buffer.byteLength === before, nm + 'the page\'s own core memory did not grow', before);
      ok(out.prog.some((q) => q.stage === 1) && out.prog.some((q) => q.stage === 2 && q.value > 0 && q.value < 1), nm + 'progress arrives while it works', out.prog.length + ' notes');
      let ref = null, cen = null;
      const pauseMain = await longestPause(async () => { await wait(10); ref = F.solve(p.m, p.fix, p.f); cen = F.centres(p.m, ref.U); await wait(10); });
      ok(ref.ok && same(out.r.res.U, ref.U) && same(out.r.res.R, ref.R) && same(out.r.cen, cen) && out.r.res.solver === ref.solver, nm + 'same numbers as the page\'s own thread', ref.solver + ', ' + ref.n + ' unknowns');
      ok(pauseBg < 100 && pauseMain > 3 * pauseBg, nm + 'the page stays free while the worker solves', 'longest pause ' + pauseBg + ' ms on the worker, ' + pauseMain + ' ms on the page');
      const big = out.x.mem > 32 << 20;
      console.log('  ' + nm + ref.n + ' unknowns, ' + ref.solver + ': longest pause of the page ' + pauseBg + ' ms with the worker, ' + pauseMain + ' ms without; the solve took ' + (out.x.mem / 1048576).toFixed(0) + ' MB of core memory, which the page keeps for good without the worker and gets back with it');
      ok(big ? !BG.info().alive && st.ended >= 1 : BG.info().alive, nm + (big ? 'after a large job the worker is ended at once, so its memory goes back' : 'after a smaller job the worker stays for the next one'), (out.x.mem / 1048576).toFixed(0) + ' MB');
      if (n !== 60) continue;
      /* the modes of the medium plate: one block of shapes, handed over */
      const fix3 = p.fix.slice(); let mo = null;
      const pauseM = await longestPause(async () => { mo = await job({ kind: 'modesS', model: { kind: 'shell', X: p.m.X, conn: p.m.conn, emat: p.m.emat }, mat: p.m.mat, fix: fix3, want: 10 }, [fix3.buffer]); });
      const mref = F.modes(p.m, p.fix, 10), nt = mo.r && mo.r.nt;
      ok(!mo.err && mo.r.res.ok && mo.r.res.shapes.length === 10 * nt && mo.r.res.modes.every((q, j) => q.f === mref.modes[j].f && single(mo.r.res.shapes.subarray(j * nt, (j + 1) * nt), mref.modes[j].shape)), nm + 'modes: same frequencies and shapes', mo.err && JSON.stringify(mo.err));
      ok(mo.prog.length >= 2 && mo.prog.every((q) => q.round > 0) && pauseM < 100, nm + 'modes: a note for every round, and the page stays free', mo.prog.length + ' rounds, longest pause ' + pauseM + ' ms');
      ok(mref.modes[0].shape.buffer === mref.shapes.buffer, nm + 'modes: the shapes are views on one block, not copies');
    }
    /* a fault in the worker ends that worker; the next job gets a new one */
    const bad = await job({ kind: 'call', lib: 'nothing', fn: 'x' }), made = st.made;
    ok(bad.err && /no such calculation/.test(bad.err.error) && !BG.info().alive, 'a fault is reported and the worker is not used again', JSON.stringify(bad.err));
    const p2 = plate(8), again = await job({ kind: 'solveS', model: { kind: 'shell', X: p2.m.X, conn: p2.m.conn, emat: p2.m.emat }, mat: p2.m.mat, fix: p2.fix.slice(), F: p2.f.slice(), g: null });
    ok(!again.err && again.r.res.ok && st.made === made + 1, 'the next job solves on a new worker');
    /* a second job takes the place of the first, which is told so */
    let first = null; BG.run(() => ({ m: { kind: 'modesS', model: null, mat: p2.m.mat, fix: p2.fix.slice(), want: 6 } }), (err) => { first = err; });
    const second = await job({ kind: 'call', lib: 'FEM3', fn: 'nothing' });
    await wait(20);
    ok(first && first.stopped && second.err && second.err.error, 'a job that is replaced is told that it was stopped');
    /* a page that goes to the background keeps no idle worker */
    await job({ kind: 'solveS', model: { kind: 'shell', X: p2.m.X, conn: p2.m.conn, emat: p2.m.emat }, mat: p2.m.mat, fix: p2.fix.slice(), F: p2.f.slice(), g: null });
    BG.tune({ idle: 150 });
    await job({ kind: 'solveS', model: null, mat: p2.m.mat, fix: p2.fix.slice(), F: p2.f.slice(), g: null });
    const warm = BG.info().alive; await wait(400);
    ok(warm && !BG.info().alive, 'a worker with nothing to do for a while is ended');
    BG.tune({ idle: 60000 });
    await job({ kind: 'solveS', model: { kind: 'shell', X: p2.m.X, conn: p2.m.conn, emat: p2.m.emat }, mat: p2.m.mat, fix: p2.fix.slice(), F: p2.f.slice(), g: null });
    const alive = BG.info().alive;
    Object.defineProperty(t.doc, 'hidden', { value: true, configurable: true }); t.doc.dispatchEvent(new w.Event('visibilitychange'));
    ok(alive && !BG.info().alive, 'a hidden page ends its idle worker');
    ok(t.errors.length === 0, 'no errors', t.errors);
    t.close();
  }

  /* ---------- where a worker cannot be used, the page solves on its own thread, as before ---------- */
  {
    const a = openS('#plate', 'throw'); all.push(a.st); await a.t.wait(20);
    a.t.click('#bSSolve');
    ok(a.t.api().busy() && /^Solving [\d,]+ unknowns\.\.\.$/.test(toast(a.t)), 'no worker allowed: Solve works on the page, with the message it always had', toast(a.t));
    ok(await until(() => !!a.t.ui().result && !a.t.api().busy()) && a.st.made === 0 && a.t.win.FEMBG.info().dead, 'and it solves');
    a.t.click('#bSModes'); ok(await until(() => !!a.t.ui().modes && !a.t.api().busy()) && a.t.errors.length === 0, 'and so do the modes', a.t.errors);
    a.t.close();

    const b = openS('#plate', 'silent'); all.push(b.st); await b.t.wait(20);
    const t0 = Date.now(); b.t.click('#bSSolve');
    ok(await until(() => !!b.t.ui().result && !b.t.api().busy()), 'a worker that never answers: the page waits a few seconds, then solves on its own thread');
    const took = Date.now() - t0;
    ok(took > 3000 && took < 7000 && b.st.made === 1 && b.st.ended === 1 && b.t.win.FEMBG.info().dead, 'the silent worker is ended and not tried again', took + ' ms');
    const ref = b.t.win.FEMSX.run(b.t.ex(), b.t.cfg()); ok(same(b.t.ui().result.U, ref.U), 'with the right numbers');
    const t1 = Date.now(); b.t.api().changed(1); b.t.click('#bSSolve'); await until(() => !!b.t.ui().result && !b.t.api().busy());
    ok(Date.now() - t1 < 1500 && b.st.made === 1, 'the next solve does not wait again');
    b.t.click('#bSModes'); ok(await until(() => !!b.t.ui().modes && !b.t.api().busy()) && b.t.errors.length === 0, 'modes too', b.t.errors);
    b.t.close();

    const c = openS('#plate', 'nomodule'); all.push(c.st); await c.t.wait(20);
    c.t.click('#bSSolve');
    ok(await until(() => !!c.t.ui().result && !c.t.api().busy()) && c.st.made === 1 && c.st.got.indexOf('ready') >= 0, 'a browser that cannot pass the compiled core on gets its bytes, and the worker solves');
    const r2 = c.t.win.FEMSX.run(c.t.ex(), c.t.cfg()); ok(same(c.t.ui().result.U, r2.U) && c.t.errors.length === 0, 'with the right numbers', c.t.errors);
    c.t.close();

    /* without the stand-in (jsdom as it is) nothing changes: this is what the other test files run */
    const d = HS.open({ hash: '#plate' }); await d.wait(20);
    ok(!d.win.FEMBG.can(), 'no Worker in the browser: the second thread is simply not used');
    d.click('#bSSolve'); ok(await until(() => !!d.ui().result && !d.api().busy()) && d.errors.length === 0, 'and Solve works');
    d.close();
  }

  /* ---------- the floater: its vibration modes come from the worker with the same numbers ---------- */
  {
    let st = null; const t = H3.open({ hash: '#floater', before: (w) => { st = FW.install(w); } }); all.push(st); await wait(300);   // the page has finished loading before its pauses are measured
    const api = t.win.FEMSketch3D;
    const pause = await longestPause(async () => { api.runModes(); await until(() => !!api.ui.modes); });
    ok(!!api.ui.modes && st.made === 1 && st.posted[1].kind === 'call', 'the floater\'s modes are worked out on the worker');
    const t2 = H3.open({ hash: '#floater' }); await wait(300);
    const api2 = t2.win.FEMSketch3D; let pauseMain = 0;
    pauseMain = await longestPause(async () => { api2.runModes(); await until(() => !!api2.ui.modes); });
    const A = api.ui.modes, B = api2.ui.modes;
    ok(A.list.length === B.list.length && A.list.every((q, i) => q.f === B.list[i].f && q.peak === B.list[i].peak && q.mm === B.list[i].mm && q.local === B.list[i].local && same(q.shape, B.list[i].shape)) && A.mass === B.mass && A.nRigid === B.nRigid, 'with the same frequencies and shapes as on the page');
    ok(pause < Math.max(pauseMain, 100), 'and no long pause of the page',   // the modes themselves can be done in a few ms, less than the two pages in this test differ by
      pause + ' ms against ' + pauseMain + ' ms');
    console.log('  floater modes: longest pause of the page ' + pause + ' ms with the worker, ' + pauseMain + ' ms without');
    /* a change of the floater while they are worked out stops them */
    api.ui.modes = null; api.runModes(); await wait(45);
    const busy = t.win.FEMBG.busy(), thick = +t.S().opts.g.pon.t || 40;
    t.click('#model3 [data-g3="pon"]'); t.setInput('in3T', thick + 5, 'change'); await wait(20);
    const draft = t.S().opts.g.pon.t === thick + 5;
    ok(busy && !!draft && !t.win.FEMBG.busy() && !api.ui.modes, 'a change of the floater stops the modes under way', busy + ' ' + !!draft);
    api.runModes(); ok(await until(() => !!api.ui.modes), 'and they can be asked for again');
    ok(t.errors.length === 0 && t2.errors.length === 0, 'no errors', t.errors.concat(t2.errors));
    t.close(); t2.close();
  }

  /* ---------- a solid too large for the profile solver's comfort: multigrid runs in the worker and gives the page's numbers ---------- */
  {
    const { t, st } = openS('#beam'); all.push(st); await t.wait(20);
    const w = t.win, F = w.FEMS, nx = 40, ny = 10, nz = 10, X = [], conn = [], id = (i, j, k) => (k * (ny + 1) + j) * (nx + 1) + i;
    for (let k = 0; k <= nz; k++) for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) X.push(4 * i / nx, 0.5 * j / ny, 0.5 * k / nz);
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) conn.push(id(i, j, k), id(i + 1, j, k), id(i + 1, j + 1, k), id(i, j + 1, k), id(i, j, k + 1), id(i + 1, j, k + 1), id(i + 1, j + 1, k + 1), id(i, j + 1, k + 1));
    const nn = X.length / 3, mat = [{ E: 210e9, nu: 0.3, t: 0.01, rho: 7850 }];
    const model = () => ({ kind: 'solid', X: w.Float64Array.from(X), conn: w.Int32Array.from(conn), emat: new w.Uint8Array(conn.length / 8) });
    const bcs = () => { const fix = new w.Uint8Array(nn * 3), f = new w.Float64Array(nn * 3); for (let q = 0; q < nn; q++) { if (X[3 * q] === 0) fix.fill(1, 3 * q, 3 * q + 3); if (Math.abs(X[3 * q] - 4) < 1e-12) f[3 * q + 2] = -1e3; } return { fix, f }; };
    const a = bcs(), b = bcs(), mp = model(); mp.mat = mat; mp.kd = F.KD;
    const page = F.solve(mp, a.fix, a.f);
    let got = null, steps = 0;
    w.FEMBG.run(() => ({ m: { kind: 'solveS', model: model(), mat: mat, kd: F.KD, fix: b.fix, F: b.f, g: null }, tr: [b.fix.buffer, b.f.buffer] }), (err, r) => { got = err || r; }, () => { steps++; });
    ok(await until(() => !!got, 60000) && got.res && got.res.ok, 'a larger solid solves on the worker', got && (got.error || (got.res && got.res.error)));
    ok(page.ok && page.solver === 'multigrid' && got.res.solver === 'multigrid', 'with the multigrid solver, there and on the page', page.solver + ' ' + (got.res && got.res.solver));
    ok(same(got.res.U, page.U) && same(got.res.R, page.R) && got.res.iterations === page.iterations, 'and the same numbers, bit for bit', got.res.iterations + ' ' + page.iterations);
    ok(steps > 0 && t.errors.length === 0, 'its progress reaches the page', steps + ' ' + t.errors);
    t.close();
  }

  all.forEach((s) => s && s.closeAll());
  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); all.forEach((s) => s && s.closeAll()); process.exit(1); });
