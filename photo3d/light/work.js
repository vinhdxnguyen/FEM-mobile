/* Photo to 3D on the processor: the same calculation away from the page, so the page stays awake and all of its memory is given back at the end. */
import './net.js';
import './store.js';
/* The library's memory is counted as it is made, to say how much was needed. It only ever grows. */
var taken = [], Real = WebAssembly.Memory;
WebAssembly.Memory = function (d) { var m = new Real(d); taken.push(m); return m; }; WebAssembly.Memory.prototype = Real.prototype;
function memory() { return taken.reduce(function (a, m) { return a + m.buffer.byteLength; }, 0); }
function say(text, part) { postMessage({ say: text, part: part }); }
onmessage = async function (e) {
  var o = e.data;
  try {
    var ort = await import(o.lib), lab = null; ort.env.logLevel = 'error'; ort.env.wasm.numThreads = o.threads; if (o.threads > 1) ort.env.wasm.initTimeout = 20000;   // threads that never start must not hold the page up
    if (o.bits) { await import('./lab.js?v=6'); lab = P3DLab(o.bits, o.id, say); }
    var M = await P3D.make({
      ort: ort, how: ['wasm'], net: o.net, small: o.small, read: P3DStore.reader(o.data, o.end, say), image: o.image, most: o.most, many: o.many, R: o.R, say: say, memory: memory, from: o.from,
      keep: lab ? null : function (s) { return P3DStore.put('run', { id: o.id, next: s.next, have: s.have, image: o.image, first: o.first }); },
      change: lab && lab.change, field: lab && lab.field, grid: lab && lab.grid
    });
    postMessage({ M: M, memory: memory() }, [M.V.buffer, M.T.buffer, M.C.buffer]);
  } catch (x) { postMessage({ bad: String(x && x.message || x) }); }
};
