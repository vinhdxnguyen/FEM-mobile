// A stand-in for the browser's Worker, Blob and blob addresses, for the tests: jsdom has none of them.
// The worker's script really runs on a second thread (a node worker thread), with messages and handed-over memory
// behaving as in a browser, so the tests drive the same worker code as a phone does.
// install(window, { mode }) puts it on a jsdom window. mode: 'ok' (default), 'throw' (a Worker cannot be made),
// 'silent' (the worker never answers), 'nomodule' (the compiled core cannot be passed on, only its bytes).
const { Worker: NodeWorker } = require('worker_threads');

const BOOT = `
const { parentPort, workerData } = require('worker_threads');
globalThis.self = globalThis;
globalThis.postMessage = (m, tr) => parentPort.postMessage(m, tr || []);
parentPort.on('message', (m) => { if (typeof globalThis.onmessage === 'function') globalThis.onmessage({ data: m }); });
(0, eval)(workerData.src);
`;

function install(window, opts) {
  opts = opts || {};
  const mode = opts.mode || 'ok';
  const urls = new Map();
  const stats = { made: 0, ended: 0, live: new Set(), posted: [], got: [], sources: [] };
  let n = 0;
  window.Blob = class Blob { constructor(parts, o) { this.text0 = (parts || []).join(''); this.type = (o && o.type) || ''; this.size = this.text0.length; } };
  window.URL.createObjectURL = (b) => { const u = 'blob:https://app.test/' + (++n); urls.set(u, b.text0); return u; };
  window.URL.revokeObjectURL = (u) => { urls.delete(u); };
  window.Worker = class Worker {
    constructor(url) {
      if (mode === 'throw') throw new Error('workers are not allowed here');
      const src = urls.get(String(url));
      if (src === undefined) throw new Error('no script at ' + url);
      this.onmessage = null; this.onerror = null; this.dead = false;
      stats.made++; stats.sources.push(src);
      this.w = new NodeWorker(mode === 'silent' ? 'setInterval(() => {}, 1000);' : BOOT, { eval: true, workerData: { src } });
      this.w.on('message', (m) => { if (this.dead) return; stats.got.push(m && m.t); if (this.onmessage) this.onmessage({ data: m }); });
      this.w.on('error', (e) => { if (!this.dead && this.onerror) this.onerror({ message: String((e && e.message) || e), preventDefault() {} }); });
      stats.live.add(this);
    }
    postMessage(m, tr) {
      if (mode === 'nomodule' && m && m.core && !(m.core instanceof Uint8Array) && !ArrayBuffer.isView(m.core)) { const e = new Error('could not be cloned'); e.name = 'DataCloneError'; throw e; }
      stats.posted.push({ t: m && (m.t || (m.core ? 'core' : '?')), kind: m && m.kind, hasModel: !!(m && m.model), tr: (tr || []).length });
      this.w.postMessage(m, tr || []);
    }
    terminate() { if (this.dead) return; this.dead = true; stats.ended++; stats.live.delete(this); this.w.terminate(); }
  };
  stats.closeAll = () => { Array.from(stats.live).forEach((w) => w.terminate()); };
  return stats;
}
module.exports = { install };
