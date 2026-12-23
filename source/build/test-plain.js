// The core without vector instructions, for browsers that do not know them: it must give the same numbers as the usual one, to the last
// bit, and the page and the offline copy must pick it up by themselves where it is needed.
// usage: NODE_PATH=<folder with jsdom and @napi-rs/canvas>/node_modules node test-plain.js
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto'), { spawnSync } = require('child_process');
if (process.argv[2] === 'numbers') {   // a process of its own for each core: prints a fingerprint of every result
  if (process.argv[3] === 'plain') { const v = WebAssembly.validate; WebAssembly.validate = function (b) { return b.length < 64 ? false : v.call(WebAssembly, b); }; }
  const src = (f) => require(path.join(__dirname, '..', 'src', f));
  global.FEMW = src('femcore.js'); global.FEMDyn = src('dyn.js'); const F = global.FEMS = src('core3s.js'); global.FEM3 = src('core3d.js'); global.FEMHeat = src('heat.js'); const X = src('models3s.js'), FEM = src('core.js');
  const print = (a) => crypto.createHash('sha1').update(Buffer.from(a.buffer, a.byteOffset, a.byteLength)).digest('hex').slice(0, 16), out = { bytes: global.FEMW.bytes().length };
  for (const [id, lv] of [['plate', 1], ['panel', 1], ['tank', 2], ['box', 1], ['blade', 1], ['tower', 1], ['rotor', 1], ['turbine', 1], ['hull', 1], ['inside', 0], ['beam', 2], ['hole', 1], ['hole', 2], ['pipe', 1]]) {
    const ex = X.build(id, lv), cfg = X.defaults(ex), bc = X.conditions(ex, cfg), nm = id + ' ' + lv;
    const s = F.solve(ex.model, bc.fix, bc.F); out[nm + ' solve'] = s.ok ? print(s.U) + print(s.R) : s.error;
    if (lv < 2) { const m = F.modes(ex.model, bc.fix, 8); out[nm + ' modes'] = m.ok ? print(m.shapes) + m.modes.map((q) => q.f).join() : m.error; }
    if (!F.hasParts(ex.model)) {
      const h = cfg.heat = X.heatDefaults(ex); h.bc[ex.regions[0].name] = { k: 'T', v: 80 }; h.q = 200;
      const t = X.heatRun(ex, cfg); out[nm + ' heat'] = t.ok ? print(t.T) : t.error;
      if (lv < 2) { const r = global.FEMDyn.m3s(F, ex.model, bc.fix, bc.F, { U: s.U }); out[nm + ' in time'] = r.ok ? (r.go(60), print(r.state().u)) : r.error; if (r.free) r.free(); }
    }
  }
  const beam = { prims: [{ id: 1, kind: 'line', pts: [[0, 0], [4, 0]] }], supports: [{ id: 2, x: 0, y: 0, type: 'clamp' }], ploads: [{ id: 3, x: 4, y: 0, fx: 0, fy: -10, m: 0 }], dloads: [], E: 210e9, A: 28.5e-4, I: 1943e-8, rho: 7850, h: 0.2 };
  out['2D cantilever'] = JSON.stringify(FEM.solve(beam)).length + ':' + crypto.createHash('sha1').update(JSON.stringify(FEM.solve(beam)) + JSON.stringify(FEM.modes(beam, 6))).digest('hex');
  console.log(JSON.stringify(out)); process.exit(0);
}
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }

/* ---------- the numbers ---------- */
const run = (which) => { const r = spawnSync(process.execPath, [__filename, 'numbers', which], { encoding: 'utf8', maxBuffer: 1 << 26 }); if (r.status) throw new Error(r.stderr); return JSON.parse(r.stdout.trim().split('\n').pop()); };
const A = run('vector'), B = run('plain');
ok(A.bytes !== B.bytes, 'the two runs use different cores', A.bytes + ' ' + B.bytes);
for (const k of Object.keys(A)) if (k !== 'bytes') ok(A[k] === B[k] && /[0-9a-f]{16}/.test(A[k]), k + ' is the same to the last bit', A[k].slice(0, 60) + ' ' + String(B[k]).slice(0, 60));

/* ---------- the page ---------- */
const HS = require('./harnessS'), PWA = path.join(__dirname, 'dist', 'pwa');
const old = (w) => { w.WebAssembly.validate = () => false; };
async function until(f, ms) { const t0 = Date.now(); while (Date.now() - t0 < (ms || 20000)) { if (f()) return true; await new Promise((r) => setTimeout(r, 10)); } return false; }
(async () => {
  const st = { storage: { 'femmobile3s.v1': JSON.stringify({ v: 1, id: 'plate', open: true, level: 1, mesh: true, field: 'vm' }) } };
  const t = HS.open(st), u = HS.open(Object.assign({ before: old }, st)); await t.wait(30);
  ok(t.win.FEMCORE_SIMD === true && t.win.FEMW.bytes().length === A.bytes, 'the page uses the core with vector instructions where it can');
  ok(u.win.FEMCORE_SIMD === false && u.win.FEMW.bytes().length === B.bytes, 'an older browser gets the one without them from the same page', u.errors[0]);
  for (const p of [t, u]) { p.api().solve(); await until(() => !!p.ui().result && !p.api().busy()); }
  const a = t.ui().result, b = u.ui().result;
  ok(a && b && a.maxU === b.maxU && a.maxVm === b.maxVm && a.U.every((v, i) => Object.is(v, b.U[i])), 'and solves with the same result', a && b && a.maxU + ' ' + b.maxU);
  t.close(); u.close();

  /* ---------- the app as published: that core is a file beside the page, which only an older browser asks for ---------- */
  const html = fs.readFileSync(path.join(PWA, 'index.html'), 'utf8'), file = fs.readFileSync(path.join(PWA, 'femcore-basic.js'), 'utf8');
  ok(html.indexOf('id="femCoreBasic"') < 0 && html.indexOf('id="femMesh"') < 0 && html.length < 1600000, 'the published page does not carry the second core, or the mesher', html.length);
  const pick = fs.readFileSync(path.join(__dirname, '..', 'src', 'femcore-pick.js'), 'utf8');
  const wrote = (simd) => { const w = [], ctx = { WebAssembly: { validate: () => simd }, Uint8Array, document: { getElementById: () => null, write: (s) => w.push(s) } }; ctx.window = ctx; vm.runInNewContext(pick, ctx); return w.join(); };
  ok(wrote(true) === '' && wrote(false) === '<script src="femcore-basic.js"></script>', 'the published page loads it only where it is needed', wrote(false));
  const ctx = {}; vm.runInNewContext(file, ctx); ok(Buffer.from(ctx.FEMCORE_BASIC, 'base64').length === B.bytes, 'the file holds that core');
  const kept = (wasm) => { const on = {}, list = []; const self = { location: new URL('https://someone.example/app/sw.js'), addEventListener: (k, f) => { on[k] = f; }, skipWaiting: () => 0 };
    vm.runInNewContext(fs.readFileSync(path.join(PWA, 'sw.js'), 'utf8'), { self, WebAssembly: wasm, Uint8Array, URL, Promise, caches: { open: () => Promise.resolve({ addAll: (l) => { list.push(...l); return Promise.resolve(); } }) } });
    let p; on.install({ waitUntil: (q) => { p = q; } }); return p.then(() => list); };
  ok((await kept({ validate: () => true })).indexOf('femcore-basic.js') < 0, 'the offline copy leaves it out on a newer phone');
  ok((await kept({ validate: () => false })).indexOf('femcore-basic.js') > 0, 'and keeps it on an older one');
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
