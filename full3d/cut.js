/* Photo: finds the object in a picture with U²-Net, a small trained network, away from the page, so that its memory is given back afterwards.
   Gets { px }, the whole picture as RGBA squeezed to 320 x 320. Answers { say } lines, then { m, share }: how much of each of those dots belongs to the object, 0 to 1, or { bad }.
   The network (4.6 MB) is kept in the store of photo3d, the library that runs it (about 14 MB) by the browser. The picture goes nowhere. */
import '../photo3d/light/net.js';
import '../photo3d/light/store.js';
var LIB = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort.wasm.min.mjs';
var CUT = 'https://huggingface.co/edgetools/u2netp/resolve/25dee37ab19c5b6ad64ba6578eba63f1ae07720c/u2netp.onnx';
onmessage = async function (e) {
  var n = 320;
  try {
    var got = await Promise.all([P3DStore.file(CUT, function () {}), import(LIB)]), ort = got[1];
    ort.env.logLevel = 'error'; ort.env.wasm.numThreads = 1;
    var s = await ort.InferenceSession.create(got[0], { executionProviders: ['wasm'] }), feed = {}; postMessage({ say: 'here' }); feed[s.inputNames[0]] = new ort.Tensor('float32', P3D.forCut(e.data.px, n), [1, 3, n, n]);
    var out = await s.run(feed), m = P3D.tidy(out[s.outputNames[0]].data, n);
    postMessage({ m: m.m, share: m.share }, [m.m.buffer]);
  } catch (x) { postMessage({ bad: String(x && x.message || x) }); }
};
