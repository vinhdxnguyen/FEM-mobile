/* Which of the two cores this browser can run. The page carries the one that uses the processor's vector instructions (WebAssembly SIMD:
   Safari 16.4, Chrome 91, Firefox 89 and later). An older browser gets the core without them, which gives the same answers, slower: from
   the page itself where it is on it, or else from the file femcore-basic.js beside the page, read before the scripts that follow. */
var FEMCORE_SIMD = (function () {
  'use strict';
  var probe = [0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11];   // the smallest module with a vector in it
  var simd = typeof WebAssembly !== 'undefined' && WebAssembly.validate(new Uint8Array(probe));
  if (!simd && typeof document !== 'undefined') {
    var el = document.getElementById('femCoreBasic');
    if (el) window.FEMCORE_BASIC = el.textContent.trim(); else document.write('<script src="femcore-basic.js"><\/script>');
  }
  return simd;
})();
if (typeof module !== 'undefined' && module.exports) module.exports = FEMCORE_SIMD;
