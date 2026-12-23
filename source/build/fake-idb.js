// A stand-in for the browser's store of large things (IndexedDB), as far as the app uses it: open, get, put, delete, count, getAllKeys.
// bases: a Map that outlives a page, so that a second page finds what the first one kept.
module.exports = function (bases, opts) {
  opts = opts || {};
  const later = (f) => setTimeout(f, 0);
  function database(name, stores) {
    return {
      name, onclose: null, createObjectStore(s) { stores.set(s, new Map()); },
      transaction(s, mode) {
        const m = stores.get(s), t = { oncomplete: null, onabort: null, onerror: null };
        const run = (f) => { const q = { result: undefined, onsuccess: null }; later(() => { if (opts.full && mode === 'readwrite') { if (t.onabort) t.onabort(); return; } q.result = f(); if (q.onsuccess) q.onsuccess(); later(() => { if (t.oncomplete) t.oncomplete(); }); }); return q; };
        t.objectStore = () => ({
          get: (k) => run(() => m.get(k)), put: (v, k) => run(() => { m.set(k, v); }), delete: (k) => run(() => { m.delete(k); }), clear: () => run(() => { m.clear(); }),
          count: (k) => run(() => (m.has(k) ? 1 : 0)), getAllKeys: () => run(() => [...m.keys()])
        });
        return t;
      }
    };
  }
  return {
    open(name) {
      const q = { result: null, onsuccess: null, onupgradeneeded: null, onerror: null };
      later(() => {
        if (opts.none) { if (q.onerror) q.onerror(); return; }
        const fresh = !bases.has(name); if (fresh) bases.set(name, new Map());
        q.result = database(name, bases.get(name)); if (fresh && q.onupgradeneeded) q.onupgradeneeded(); if (q.onsuccess) q.onsuccess();
      });
      return q;
    }
  };
};
