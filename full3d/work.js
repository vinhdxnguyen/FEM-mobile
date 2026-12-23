/* Full 3D object, on the processor: the calculation of photo3d/light, away from the page. The one difference is where a calculation that is cut short is kept. */
import '../photo3d/light/work.js';
import './keep.js';
var put = P3DStore.put;
P3DStore.put = function (k, v) { return k === 'run' ? FEMKept.put(k, v) : put(k, v); };
