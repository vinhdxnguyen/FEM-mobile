/* Loader for the WebAssembly core (femcore.wasm, built from core-rs/ and embedded as base64 in femcore-wasm.js; see femcore-pick.js for older browsers).
   Gives small helpers to copy arrays in and results out. Works in a browser page, a Worker and Node. */
var FEMW = (function () {
  'use strict';
  /* A background worker is handed the core already compiled (FEMCORE_MOD), or its bytes, so it carries no second copy of the base64 text. */
  var given = typeof FEMCORE_MOD !== 'undefined' ? FEMCORE_MOD : null;
  var simd = given ? true : typeof FEMCORE_SIMD !== 'undefined' ? FEMCORE_SIMD : require('./femcore-pick.js');   // the core with vector instructions, or the one without
  var b64 = given ? '' : simd ? (typeof FEMCORE_WASM !== 'undefined' ? FEMCORE_WASM : require('./femcore-wasm.js')) : (typeof FEMCORE_BASIC !== 'undefined' ? FEMCORE_BASIC : require('./femcore-basic.js'));
  function bytesOf(s) {
    if (typeof Buffer !== 'undefined' && Buffer.from) return new Uint8Array(Buffer.from(s, 'base64'));
    var bin = atob(s), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  var W = { onProgress: null, onGrow: null };
  /* progress(stage, value): 1 numbering and assembly, 2 factorisation (value: share done), 3 iterations (value: count). Return false to stop. */
  var perf = typeof performance !== 'undefined' && performance.now ? performance : Date;
  var imports = { env: {
    progress: function (stage, value) { return W.onProgress ? (W.onProgress(stage, value) === false ? 0 : 1) : 1; },
    clock: function () { return perf.now(); },                       // for the time the solver's arithmetic takes (meter.rs)
    grew: function () { if (W.onGrow) W.onGrow(); }                  // the core has just taken more memory
  } };
  var mod = given instanceof WebAssembly.Module ? given : new WebAssembly.Module(given || bytesOf(b64));
  var inst = new WebAssembly.Instance(mod, imports), x = inst.exports;
  W.x = x;
  W.mod = mod;                                         // the compiled core, to hand to a worker
  W.bytes = function () { return bytesOf(b64); };     // its bytes, for a browser that cannot pass the compiled core on
  /* What a run takes, for the line on the screen (meter.js): held, the core's memory in bytes; most, the most of it in use at once since
     W.restart(), with the part it starts with; ops, the solver's arithmetic operations since then; ms, the time they took. */
  var base = x.memory.buffer.byteLength;               // what the core has before any run
  W.restart = function () { x.meter_reset(); };
  W.meter = function () { var held = x.memory.buffer.byteLength; return { held: held, most: Math.min(held, base + x.meter_most()), ops: x.meter_ops(), ms: x.meter_ms() }; };
  var live = [];
  /* Copy a typed array or plain array into wasm memory; freed by W.done(). type: 'f64' | 'u32' | 'u8' */
  W.put = function (a, type) {
    if (a === null || a === undefined) return 0;
    var n = a.length, size = type === 'f64' ? 8 : type === 'u32' ? 4 : 1, bytes = Math.max(8, n * size), p = x.walloc(bytes), buf = x.memory.buffer;
    var v = type === 'f64' ? new Float64Array(buf, p, n) : type === 'u32' ? new Uint32Array(buf, p, n) : new Uint8Array(buf, p, n);
    if (type === 'u8') { for (var i = 0; i < n; i++) v[i] = a[i] ? 1 : 0; } else v.set(a);
    live.push([p, bytes]);
    return p;
  };
  /* A writable f64 block of n numbers; read it back with W.read(p, n). */
  W.block = function (n) { var bytes = Math.max(8, n * 8), p = x.walloc(bytes); live.push([p, bytes]); return p; };
  W.read = function (p, n) { return new Float64Array(x.memory.buffer, p, n).slice(); };
  W.write = function (p, a, into) { if (into) { into.set(new Float64Array(x.memory.buffer, p, into.length)); } else new Float64Array(x.memory.buffer, p, a.length).set(a); };
  W.done = function () { for (var i = 0; i < live.length; i++) x.wfree(live[i][0], live[i][1]); live.length = 0; };
  /* Result slot as a fresh Float64Array (copied out, so it survives later calls). */
  W.out = function (slot) { var n = x.out_len(slot); if (!n) return new Float64Array(0); return new Float64Array(x.memory.buffer, x.out_ptr(slot), n).slice(); };
  /* The same slot where the core holds it, not copied: to be read at once, before the next call to the core. */
  W.view = function (slot) { return new Float64Array(x.memory.buffer, x.out_ptr(slot), x.out_len(slot)); };
  W.clear = function () { x.out_clear(); };
  return W;
})();
if (typeof module !== 'undefined' && module.exports) module.exports = FEMW;
