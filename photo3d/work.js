/* Photo to 3D on the processor: the same calculation away from the page, so the page stays awake and all of its memory is given back at the end. */
import './net.js';
import './store.js';
function say(text, part) { postMessage({ say: text, part: part }); }
onmessage = async function (e) {
  var o = e.data;
  try {
    var ort = await import(o.lib); ort.env.logLevel = 'error'; ort.env.wasm.numThreads = 1;
    var M = await P3D.make({ ort: ort, how: ['wasm'], net: o.net, small: o.small, read: P3DStore.reader(o.data, o.end, say), image: o.image, most: o.most, R: o.R, say: say });
    postMessage({ M: M }, [M.V.buffer, M.T.buffer, M.C.buffer]);
  } catch (x) { postMessage({ bad: String(x && x.message || x) }); }
};
