/* Full 3D object: what the app keeps of it on this device, in a store of its own, so that a try on the test pages never touches it.
   'photo': the picture with its object cut out, on its way from Photo in the app to this folder, { px (RGBA), w, h, by, outline }, by: what found the object. It goes when the shape is
            there.
   'run':   a calculation that was cut short, as photo3d/light/work.js writes it.
   'shape': the finished shape with every change made to it, as photo3d/shape.js writes it.
   'about': its sizes in words, for the list in the app.
   'go':    where the app opens when this folder is left, { to: 'outline', at (the time), made (which photo) } or { to: 'mesh', at, m: as 'mesh' }. It is written here and not into the session's storage, of which
            a page that a browser holds in the background can see an old state.
   'mesh':  the finished shape as it is now, for the mesher of the app: { V: points with x to the right, y away from the camera and z up, T: triangles, mm: how
            many millimetres one step of V is, 0 while no length was typed }. It is always written together with 'shape' and 'about'.
   The network lies in the other store, photo3d, which the test pages use too, so a device that has it never loads it again. */
globalThis.FEMKept = (function () {
  'use strict';
  var base = null;
  function open() {
    return base || (base = new Promise(function (ok) {
      try {
        var q = indexedDB.open('femmobile-full3d', 1); q.onupgradeneeded = function () { q.result.createObjectStore('kept'); };
        q.onsuccess = function () { ok(q.result); }; q.onerror = q.onblocked = function () { ok(null); };
      } catch (e) { ok(null); }
    }).then(function (d) { if (!d) base = null; else d.onclose = function () { base = null; }; return d; }));
  }
  function ask(mode, f, again) {   // undefined: not there, or this browser keeps nothing. For a change: true when it is done
    return open().then(function (d) {
      return d ? new Promise(function (ok) {
        try {
          var t = d.transaction('kept', mode), q = f(t.objectStore('kept')), v; q.onsuccess = function () { v = q.result; };
          t.oncomplete = function () { ok(mode === 'readwrite' ? true : v); }; t.onabort = t.onerror = function () { if (mode === 'readwrite' || again) return ok(undefined); base = null; ok(ask(mode, f, true)); };
        } catch (e) { base = null; ok(again ? undefined : ask(mode, f, true)); }   // a phone may close the store of a page that was away: it is opened once more
      }) : undefined;
    });
  }
  return {
    get: function (k) { return ask('readonly', function (s) { return s.get(k); }); },
    has: function (k) { return ask('readonly', function (s) { return s.count(k); }).then(function (n) { return n > 0; }); },
    all: function (o) { return ask('readwrite', function (s) { var q; Object.keys(o).forEach(function (k) { q = o[k] === null ? s.delete(k) : s.put(o[k], k); }); return q; }); },     // several at once, all or none; null takes one away
    put: function (k, v) { return ask('readwrite', function (s) { return s.put(v, k); }); },
    del: function (k) { return ask('readwrite', function (s) { return s.delete(k); }); }
  };
})();
