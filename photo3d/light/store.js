/* Photo to 3D, what stays on the device: files, and pieces of the one large file, by their address. Used by the page and by its worker. */
globalThis.P3DStore = (function () {
  'use strict';
  var PIECE = 16 * 1024 * 1024, base = null;
  function shelf() {
    return base || (base = new Promise(function (ok) {
      try { var q = indexedDB.open('photo3d', 1); q.onupgradeneeded = function () { q.result.createObjectStore('bytes'); }; q.onsuccess = function () { ok(q.result); }; q.onerror = function () { ok(null); }; } catch (e) { ok(null); }
    }));
  }
  function ask(mode, f) {   // an answer of undefined means: not there, or this browser keeps nothing
    return shelf().then(function (d) {
      return d ? new Promise(function (ok) { try { var t = d.transaction('bytes', mode), q = f(t.objectStore('bytes')), v; q.onsuccess = function () { v = q.result; }; t.oncomplete = function () { ok(mode === 'readwrite' ? true : v); }; t.onabort = t.onerror = function () { ok(undefined); }; } catch (e) { ok(undefined); } }) : undefined;
    });
  }
  function get(k) { return ask('readonly', function (s) { return s.get(k); }); }
  function put(k, b) { return ask('readwrite', function (s) { return s.put(b, k); }); }
  function names() { return ask('readonly', function (s) { return s.getAllKeys(); }).then(function (k) { return k || []; }); }
  function del(k) { return ask('readwrite', function (s) { return s.delete(k); }); }
  function clear() { return ask('readwrite', function (s) { return s.clear(); }); }
  async function answer(url, range, say) {
    var wait = 1000, last;
    for (var k = 0; k < 4; k++) {   // a phone's connection drops now and then
      try {
        var r = await fetch(url, range ? { headers: { Range: 'bytes=' + range[0] + '-' + (range[1] - 1) } } : {});
        if (!r.ok || (range && r.status !== 206)) { if (r.body) r.body.cancel().catch(function () {}); if (r.ok) { k = 9; throw new Error('it does not give pieces of a file'); } throw new Error('it answered ' + r.status); }
        var b = await r.arrayBuffer(); if (range && b.byteLength !== range[1] - range[0]) throw new Error('a piece came with ' + b.byteLength + ' bytes, not ' + (range[1] - range[0]));
        return b;
      } catch (e) { last = e; say('  download failed: ' + (e && e.message)); if (k < 3) await new Promise(function (ok) { setTimeout(ok, wait); }); wait *= 2; }
    }
    throw new Error('The download failed: ' + (last && last.message));
  }
  async function file(url, say) { var b = await get(url); if (!b) { b = await answer(url, null, say); await put(url, b); } return new Uint8Array(b); }
  function span(k, end) { return [k * PIECE, Math.min(end, (k + 1) * PIECE)]; }
  function reader(url, end, say) {   // puts bytes [from, to) of the large file into `out` at o, from its pieces
    var at = -1, now = null;
    return async function (from, to, out, o) {
      for (var p = from; p < to;) {
        var i = Math.floor(p / PIECE), q = span(i, end); if (at !== i) { now = null; now = await get(url + '#' + i) || await answer(url, q, say); at = i; }
        var z = Math.min(to, q[1]); out.set(new Uint8Array(now, p - q[0], z - p), o + p - from); p = z;
      }
    };
  }
  return { PIECE: PIECE, get: get, put: put, del: del, names: names, clear: clear, answer: answer, file: file, span: span, reader: reader };
})();
