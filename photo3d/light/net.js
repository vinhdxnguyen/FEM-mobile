/* Photo to 3D, the calculation without the page: cuts a trained network into parts that run one after the other, reads the field it gives,
   and makes a closed surface from it. Nothing here touches the page, so it also runs in Node. */
globalThis.P3D = (function () {
  'use strict';

  /* ---------- a network file (ONNX) as pieces of bytes ----------
     The file is a list of numbered fields, each a number or a run of bytes. Only the few fields named below are looked into; everything else is copied as it is. */
  function fields(b, at, end) {
    var out = [], p = at;
    function num() { var r = 0, m = 1, x; do { x = b[p++]; r += (x & 127) * m; m *= 128; } while (x & 128); return r; }
    while (p < end) {
      var s = p, key = num(), id = Math.floor(key / 8), kind = key % 8, f = { id: id, kind: kind, from: s };
      if (kind === 0) f.v = num(); else if (kind === 2) { var n = num(); f.at = p; p += n; } else if (kind === 5) p += 4; else if (kind === 1) p += 8; else throw new Error('The network file could not be read.');
      f.end = p; out.push(f);
    }
    return out;
  }
  var dec = new TextDecoder(), enc = new TextEncoder();
  function str(b, f) { return dec.decode(b.subarray(f.at, f.end)); }
  function varint(n) { var o = []; do { var x = n % 128; n = Math.floor(n / 128); o.push(n ? x + 128 : x); } while (n); return o; }
  function joined(list) { var n = 0, o, i; for (i = 0; i < list.length; i++) n += list[i].length; o = new Uint8Array(n); for (n = i = 0; i < list.length; i++) { o.set(list[i], n); n += list[i].length; } return o; }
  function bytes(id, u8) { return joined([varint(id * 8 + 2), varint(u8.length), u8]); }
  function text(id, s) { return bytes(id, enc.encode(s)); }
  function whole(id, n) { return joined([varint(id * 8), varint(n)]); }

  /* The names that a network inside a step (the two sides of an "if") takes from the network round it. */
  function outer(b, at, end) {
    var made = new Set(), need = new Set(), nodes = [], ends = [];
    fields(b, at, end).forEach(function (f) {
      if (f.id === 1) nodes.push(f); if (f.id !== 5 && f.id !== 11 && f.id !== 12) return;
      fields(b, f.at, f.end).forEach(function (q) { if (q.id === (f.id === 5 ? 8 : 1) && q.kind === 2) { if (f.id === 12) ends.push(str(b, q)); else made.add(str(b, q)); } });
    });
    nodes.forEach(function (f) { var n = step(b, f); n.needs.forEach(function (x) { if (!made.has(x)) need.add(x); }); n.out.forEach(function (x) { made.add(x); }); });
    ends.forEach(function (x) { if (!made.has(x)) need.add(x); }); return need;
  }
  /* One step: its kind, what it takes and gives, and all it needs, also for the networks inside it. */
  function step(b, f) {
    var n = { raw: b.subarray(f.from, f.end), in: [], out: [], op: '', needs: null }, more = [];
    fields(b, f.at, f.end).forEach(function (q) {
      if (q.id === 1) n.in.push(str(b, q)); else if (q.id === 2) n.out.push(str(b, q)); else if (q.id === 4) n.op = str(b, q);
      else if (q.id === 5) fields(b, q.at, q.end).forEach(function (a) { if (a.kind === 2 && (a.id === 6 || a.id === 11)) outer(b, a.at, a.end).forEach(function (x) { more.push(x); }); });
    });
    n.in = n.in.filter(Boolean); n.out = n.out.filter(Boolean); n.needs = more.length ? Array.from(new Set(n.in.concat(more))) : n.in; return n;
  }
  /* What the network is made of: its steps in order, with the names each one takes and gives, and its weights with their place in the file beside it. */
  function open(b) {
    var N = { b: b, head: [], nodes: [], weights: new Map(), types: new Map(), inputs: [], outputs: [], fixed: new Map(), level: 0 }, graph = null;
    fields(b, 0, b.length).forEach(function (f) {
      if (f.id === 7) { graph = f; return; } N.head.push(b.subarray(f.from, f.end));
      if (f.id === 8) { var d = '', v = 0; fields(b, f.at, f.end).forEach(function (q) { if (q.id === 1) d = str(b, q); if (q.id === 2) v = q.v; }); if (!d || d === 'ai.onnx') N.level = v; }   // which edition of the steps it is written in
    });
    if (!graph) throw new Error('The network file holds no network.');
    function named(f) {   // a value with its name and the kind of its numbers
      var v = { raw: b.subarray(f.from, f.end), name: '', type: 0 };
      fields(b, f.at, f.end).forEach(function (q) {
        if (q.id === 1) v.name = str(b, q);
        if (q.id === 2) fields(b, q.at, q.end).forEach(function (t) { if (t.id === 1) fields(b, t.at, t.end).forEach(function (e) { if (e.id === 1) v.type = e.v; }); });
      });
      return v;
    }
    fields(b, graph.at, graph.end).forEach(function (f) {
      if (f.id === 1) {
        var n = step(b, f);
        if (n.op === 'Constant') N.fixed.set(n.out[0], n.raw); else N.nodes.push(n);
      } else if (f.id === 5) {
        var w = { name: '', keep: [], file: '', at: 0, size: 0, type: 1 };
        fields(b, f.at, f.end).forEach(function (q) {
          if (q.id === 8) w.name = str(b, q);
          if (q.id === 2) w.type = q.v;
          if (q.id === 13) { var k = '', v = ''; fields(b, q.at, q.end).forEach(function (e) { if (e.id === 1) k = str(b, e); if (e.id === 2) v = str(b, e); }); if (k === 'location') w.file = v; if (k === 'offset') w.at = +v; if (k === 'length') w.size = +v; }
          else w.keep.push(b.subarray(q.from, q.end));
        });
        N.weights.set(w.name, w);
      } else if (f.id === 11 || f.id === 12 || f.id === 13) { var v = named(f); N.types.set(v.name, v.type); if (f.id === 11) N.inputs.push(v); if (f.id === 12) N.outputs.push(v); }
    });
    N.inputs = N.inputs.filter(function (v) { return !N.weights.has(v.name); });
    N.size = 0; N.weights.forEach(function (w) { N.size += w.size; });
    return N;
  }
  /* The step where every dot of the picture is compared with every other one needs one very large table: 3072 x 3072 numbers, 16 times over, is 604 MB.
     Each row of it is used on its own, so the rows are done in `many` groups, one group after the other, with the same result. Returns [tables done so, tables left whole, wide steps done so]. */
  function thin(N, many) {
    var uses = new Map(), by = new Map(), done = 0, left = 0, wide = 0, out = [], skip = new Set(), put = new Map(), i;
    function use(x, i) { if (!uses.has(x)) uses.set(x, []); uses.get(x).push(i); }
    N.nodes.forEach(function (n, i) { n.needs.forEach(function (x) { use(x, i); }); n.out.forEach(function (x) { by.set(x, i); }); }); N.outputs.forEach(function (v) { use(v.name, -1); });
    function only(i) { var o = N.nodes[i].out, u = o.length === 1 && uses.get(o[0]); return u && u.length === 1 && u[0] >= 0 ? u[0] : -1; }   // the one step that takes what step i gives
    function flat(x) { return N.weights.has(x) || N.fixed.has(x); }
    function node(op, ins, outs, attr) { return { op: op, in: ins, needs: ins, out: outs, raw: bytes(1, joined(ins.map(function (x) { return text(1, x); }).concat(outs.map(function (x) { return text(2, x); }), [text(4, op)], attr ? [bytes(5, attr)] : []))) }; }
    function again(n, ins, outs) {   // the same step on other values
      var a = fields(n.raw, 0, n.raw.length)[0], keep = fields(n.raw, a.at, a.end).filter(function (q) { return q.id > 3; }).map(function (q) { return n.raw.subarray(q.from, q.end); });
      return { op: n.op, in: ins, needs: ins, out: outs, raw: bytes(1, joined(ins.map(function (x) { return text(1, x); }).concat(outs.map(function (x) { return text(2, x); }), keep))) };
    }
    function list(name, v) { var d = new DataView(new ArrayBuffer(8 * v.length)); v.forEach(function (x, i) { d.setBigInt64(8 * i, BigInt(x), true); }); N.weights.set(name, { name: name, file: '', at: 0, size: 0, type: 7, keep: [whole(1, v.length), whole(2, 7), text(8, name), bytes(9, new Uint8Array(d.buffer))] }); return name; }
    var axis = joined([text(1, 'axis'), whole(3, 0).subarray(0, 1), new Uint8Array([254, 255, 255, 255, 255, 255, 255, 255, 255, 1]), whole(20, 2)]);   // the last but one direction: -2
    function split(q, tag, f) {   // rows of q in groups whose sizes are worked out from its own size, f(group, k) gives the steps for one group and the name of its result
      var L = [], res = [], names = [], k; for (k = 0; k < many; k++) names.push(tag + 'q' + k);
      L.push(node('Shape', [q], [tag + 's']), node('Gather', [tag + 's', 'thin.at'], [tag + 'n']), node('Add', [tag + 'n', 'thin.up'], [tag + 'u']), node('Div', [tag + 'u', 'thin.by'], [tag + 'z']), node('Split', [q, tag + 'z'], names, axis));
      names.forEach(function (x, k) { var g = f(x, k); L = L.concat(g.steps); res.push(g.gives); }); return { steps: L, parts: res };
    }
    /* The other large step makes 8192 numbers for each of the 3072 rows and brings them back to 1024. No row looks at another one there, so the steps between
       the two weighings are found, checked for that, and done in groups of rows as well. */
    var EACH = new Set(['Erf', 'Cast', 'Sqrt', 'Sigmoid', 'Tanh', 'Neg', 'Exp', 'Identity', 'Gelu', 'Relu']), TWO = new Set(['Add', 'Sub', 'Mul', 'Div', 'Pow']), SIZE = new Set(['Unsqueeze', 'Squeeze', 'Concat']);
    function last(x) { var t = x && fixed(N, x); return !!t && t.ints.length === 1 && (t.ints[0] === -1 || t.ints[0] === 2); }   // counts along a row, not across rows
    function between(a) {
      var A = N.nodes[a], vals = new Set(A.out), sizes = new Set(), list = [], j;
      for (j = a + 1; j < N.nodes.length && j < a + 80; j++) {
        var n = N.nodes[j], mine = n.needs.filter(function (x) { return vals.has(x); }); if (!mine.length) continue;
        if (n.op === 'MatMulNBits') {
          if (n.in[0] !== mine[0] || mine.length > 1) return null; list.push(j); var inside = new Set(list), ok = true;
          vals.forEach(function (x) { (uses.get(x) || []).forEach(function (u) { if (!inside.has(u)) ok = false; }); }); return ok ? list : null;
        }
        if (n.needs !== n.in || n.in.some(function (x) { return !vals.has(x) && !flat(x); })) return null;
        var ofSize = mine.every(function (x) { return sizes.has(x); }), good = false;
        if (n.op === 'Shape') { good = true; ofSize = true; }
        else if (ofSize) good = n.op === 'Gather' ? last(n.in[1]) : EACH.has(n.op) || TWO.has(n.op) || SIZE.has(n.op);
        else if (EACH.has(n.op)) good = true;
        else if (TWO.has(n.op)) good = n.in.every(function (x) { if (vals.has(x)) return true; var t = fixed(N, x); return t && t.dims.slice(0, -1).every(function (v) { return v === 1; }); });
        else if (n.op === 'Slice') good = n.in.length === 4 && vals.has(n.in[0]) && last(n.in[3]);
        if (!good) return null; list.push(j); n.out.forEach(function (x) { vals.add(x); if (ofSize) sizes.add(x); });
      }
      return null;
    }
    if (N.level < 13) return [0, N.nodes.filter(function (n) { return n.op === 'Softmax'; }).length];
    N.nodes.forEach(function (n, i) {
      var g = null, tag = 'thin' + i + '.';
      if (n.op === 'Softmax') {
        var up = by.get(n.in[0]), mid = [], j;
        while (up !== undefined && only(up) >= 0 && (N.nodes[up].op === 'Mul' || N.nodes[up].op === 'Div' || N.nodes[up].op === 'Add')) {   // a scale or a fixed shift between the table and its weighing
          var m = N.nodes[up], side = m.in.filter(function (x) { return !flat(x); }); if (m.in.length !== 2 || side.length !== 1) break; mid.unshift(up); up = by.get(side[0]);
        }
        var end = only(i), A = N.nodes[up], Z = N.nodes[end];
        if (up === undefined || only(up) < 0 || A.op !== 'MatMul' || end < 0 || Z.op !== 'MatMul' || Z.in[0] !== n.out[0] || flat(A.in[0])) { left++; return; }
        g = split(A.in[0], tag, function (q, k) {
          var S = [again(A, [q, A.in[1]], [tag + 'a' + k])], was = A.out[0], is = tag + 'a' + k;
          mid.concat([i]).forEach(function (j) { var x = N.nodes[j], to = tag + 'm' + j + '.' + k; S.push(again(x, x.in.map(function (y) { return y === was ? is : y; }), [to])); was = x.out[0]; is = to; });
          S.push(again(Z, [is, Z.in[1]], [tag + 'y' + k])); return { steps: S, gives: tag + 'y' + k };
        });
        [up, i, end].concat(mid).forEach(function (j) { skip.add(j); }); put.set(end, g.steps.concat([node('Concat', g.parts, Z.out, axis)])); done++;
      } else if ((n.op === 'MultiHeadAttention' || n.op === 'Attention') && n.in.length === 3 && n.out.length === 1) {
        g = split(n.in[0], tag, function (q, k) { return { steps: [again(n, [q, n.in[1], n.in[2]], [tag + 'y' + k])], gives: tag + 'y' + k }; });
        skip.add(i); put.set(i, g.steps.concat([node('Concat', g.parts, n.out, axis)])); done++;
      } else if (/Attention$/.test(n.op)) left++;
      else if (n.op === 'MatMulNBits' && !skip.has(i) && !flat(n.in[0])) {
        var L = between(i); if (!L || L.length < 2 || L.some(function (j) { return skip.has(j); })) return; var to = L[L.length - 1], all = [i].concat(L);
        g = split(n.in[0], tag, function (q, k) {
          var named = new Map([[n.in[0], q]]), S = [];
          all.forEach(function (j) { var x = N.nodes[j], ins = x.in.map(function (y, m) { return j === i && m > 0 ? y : named.get(y) || y; }), outs = x.out.map(function (y) { return tag + k + '.' + y; }); S.push(again(x, ins, outs)); if (j === i) named.clear(); x.out.forEach(function (y, m) { named.set(y, outs[m]); }); });
          return { steps: S, gives: tag + k + '.' + N.nodes[to].out[0] };
        });
        all.forEach(function (j) { skip.add(j); }); put.set(to, g.steps.concat([node('Concat', g.parts, N.nodes[to].out, axis)])); wide++;
      }
    });
    if (!done && !wide) return [0, left, 0];
    list('thin.at', [-2]); list('thin.by', [many]); list('thin.up', Array.from({ length: many }, function (x, i) { return i; }));
    N.nodes.forEach(function (n, i) { if (put.has(i)) out = out.concat(put.get(i)); else if (!skip.has(i)) out.push(n); }); N.nodes = out;
    return [done, left, wide];
  }
  /* What is known of a fixed value: its size in each direction, and its numbers when they are whole ones. */
  function fixed(N, x) {
    var b, at, end, t = { dims: [], ints: [] };
    if (N.weights.has(x)) { b = joined(N.weights.get(x).keep); at = 0; end = b.length; }
    else { b = N.fixed.get(x); if (!b) return null; var n = fields(b, 0, b.length)[0]; fields(b, n.at, n.end).forEach(function (q) { if (q.id === 5) fields(b, q.at, q.end).forEach(function (a) { if (a.id === 5 && a.kind === 2) { at = a.at; end = a.end; } if (a.id === 3 && a.kind === 0) t.ints.push(a.v); }); }); if (at === undefined) return t; }
    function put(from, to) { var p = from; while (p < to) { var r = 0n, k = 0n, y; do { y = b[p++]; r |= BigInt(y & 127) << k; k += 7n; } while (y & 128); t.list.push(Number(BigInt.asIntN(64, r))); } }
    var type = 0, raw = null; fields(b, at, end).forEach(function (q) { if (q.id === 1) { t.list = t.dims; if (q.kind === 2) put(q.at, q.end); else t.dims.push(q.v); } if (q.id === 2) type = q.v; if (q.id === 7) { t.list = t.ints; if (q.kind === 2) put(q.at, q.end); else put(q.from + 1, q.end); } if (q.id === 9) raw = b.slice(q.at, q.end); });
    if (raw && type === 7) { var d = new DataView(raw.buffer); for (var i = 0; i + 8 <= raw.length; i += 8) t.ints.push(Number(d.getBigInt64(i, true))); } return t;
  }
  /* Where to cut: parts of about `most` bytes of weights, each cut where the fewest values have to be handed on.
     Returns [{ first, last, takes, gives, weights, size }]. */
  function plan(N, most) {
    var n = N.nodes.length, made = new Map(), last = new Map(), i, sum = new Float64Array(n + 1), seen = new Set(), want = Math.max(1, Math.round(N.size / most)), cuts = [-1];
    N.inputs.forEach(function (v) { made.set(v.name, -1); });
    for (i = 0; i < n; i++) {
      var add = 0; N.nodes[i].needs.forEach(function (x) { last.set(x, i); var w = N.weights.get(x); if (w && !seen.has(x)) { seen.add(x); add += w.size; } });
      N.nodes[i].out.forEach(function (x) { made.set(x, i); }); sum[i + 1] = sum[i] + add;
    }
    N.outputs.forEach(function (v) { last.set(v.name, n); });
    var over = new Int32Array(n + 1);   // how many values are handed on after each step
    made.forEach(function (at, x) { var to = last.get(x); if (to === undefined) return; for (var k = Math.max(0, at); k < to && k < n; k++) over[k]++; });
    for (var c = 1; c < want; c++) {
      var goal = N.size * c / want, room = N.size / want * 0.4, best = -1, score = Infinity;
      for (i = cuts[cuts.length - 1] + 1; i < n - 1; i++) { var far = Math.abs(sum[i + 1] - goal); if (far > room) continue; var s = over[i] + far / room * 0.9; if (s < score) { score = s; best = i; } }
      if (best >= 0) cuts.push(best);
    }
    cuts.push(n - 1);
    var parts = [];
    for (c = 0; c + 1 < cuts.length; c++) {
      var a = cuts[c] + 1, z = cuts[c + 1], takes = new Set(), gives = [], ws = new Set(), fix = new Set(), size = 0;
      for (i = a; i <= z; i++) N.nodes[i].needs.forEach(function (x) { if (N.weights.has(x)) ws.add(x); else if (N.fixed.has(x)) fix.add(x); else if (made.has(x) && made.get(x) < a) takes.add(x); });
      for (i = a; i <= z; i++) N.nodes[i].out.forEach(function (x) { if (last.get(x) > z) gives.push(x); });
      ws.forEach(function (x) { size += N.weights.get(x).size; });
      parts.push({ first: a, last: z, takes: Array.from(takes), gives: gives, weights: Array.from(ws), fixed: Array.from(fix), size: size });
    }
    return parts;
  }
  /* One part as a network of its own; `kinds` says what kind of numbers each value handed to it holds. Its weights come from one block of bytes, put together from `runs`: stretches of the big file, [from, to). */
  var KIND = { float32: 1, uint8: 2, int8: 3, uint16: 4, int16: 5, int32: 6, int64: 7, bool: 9, float16: 10, float64: 11, uint32: 12, uint64: 13 };
  function part(N, p, kinds) {
    var ws = p.weights.map(function (x) { return N.weights.get(x); }), far = ws.filter(function (w) { return w.file; }).sort(function (a, b) { return a.at - b.at; }), runs = [], G = [], i, to = new Map(), base = 0;
    far.forEach(function (w) {
      var r = runs[runs.length - 1];
      if (!r || w.at > r.to + 65536) runs.push(r = { from: w.at, to: w.at, base: base = r ? align(r.base + r.to - r.from) : 0 });
      r.to = Math.max(r.to, w.at + w.size); to.set(w.name, r.base + w.at - r.from);
    });
    function value(id, x, t) { return bytes(id, joined(t ? [text(1, x), bytes(2, bytes(1, whole(1, t)))] : [text(1, x)])); }
    p.fixed.forEach(function (x) { G.push(N.fixed.get(x)); });
    for (i = p.first; i <= p.last; i++) G.push(N.nodes[i].raw);
    G.push(text(2, 'part'));
    ws.forEach(function (w) {
      var t = w.keep.slice(); if (w.file) [['location', 'w'], ['offset', String(to.get(w.name))], ['length', String(w.size)]].forEach(function (q) { t.push(bytes(13, joined([text(1, q[0]), text(2, q[1])]))); });
      G.push(bytes(5, joined(t)));
    });
    p.takes.forEach(function (x) { G.push(value(11, x, KIND[kinds && kinds[x]] || N.types.get(x) || 1)); }); p.gives.forEach(function (x) { G.push(value(12, x, N.types.get(x))); });
    var end = runs[runs.length - 1];
    return { net: joined(N.head.concat([bytes(7, joined(G))])), to: to, runs: runs, size: end ? end.base + end.to - end.from : 0, file: far.length ? far[0].file : '' };
  }
  function align(n) { return Math.ceil(n / 4096) * 4096; }

  /* ---------- the picture ---------- */
  /* What to give the cut-out network: the picture as n x n dots (rgba), red, green and blue one after the other, brought to the spread it was trained with. */
  function forCut(px, n) {
    var out = new Float32Array(3 * n * n), top = 1, i, c, mean = [0.485, 0.456, 0.406], dev = [0.229, 0.224, 0.225];
    for (i = 0; i < 4 * n * n; i++) if (i % 4 < 3 && px[i] > top) top = px[i];
    for (i = 0; i < n * n; i++) for (c = 0; c < 3; c++) out[c * n * n + i] = (px[4 * i + c] / top - mean[c]) / dev[c];
    return out;
  }
  /* Its answer, n x n numbers from 0 to 1, as how much of each dot belongs to the object: specks away from the main pieces are taken out. */
  function tidy(m, n) {
    var lo = Infinity, hi = -Infinity, i, out = new Float32Array(n * n), no = new Int32Array(n * n), cnt = [0], stack = [], big = 0;
    for (i = 0; i < n * n; i++) { if (m[i] < lo) lo = m[i]; if (m[i] > hi) hi = m[i]; }
    for (i = 0; i < n * n; i++) out[i] = hi > lo ? (m[i] - lo) / (hi - lo) : 0;
    function near(i, f) { var x = i % n, y = (i - x) / n; if (x > 0) f(i - 1); if (x < n - 1) f(i + 1); if (y > 0) f(i - n); if (y < n - 1) f(i + n); }
    for (i = 0; i < n * n; i++) {
      if (no[i] || out[i] <= 0.5) continue;
      var k = cnt.length; cnt.push(0); stack.push(i); no[i] = k;
      while (stack.length) { var a = stack.pop(); cnt[k]++; near(a, function (b) { if (!no[b] && out[b] > 0.5) { no[b] = k; stack.push(b); } }); }
      if (cnt[k] > big) big = cnt[k];
    }
    var on = new Uint8Array(n * n), front = [], next, step;
    for (i = 0; i < n * n; i++) if (no[i] && cnt[no[i]] >= 0.1 * big) { on[i] = 1; front.push(i); }
    for (step = 0; step < Math.ceil(n / 60); step++) { next = []; front.forEach(function (a) { near(a, function (b) { if (!on[b]) { on[b] = 1; next.push(b); } }); }); front = next; }   // the soft rim stays
    for (i = 0; i < n * n; i++) if (!on[i] || out[i] < 0.05) out[i] = 0;
    return { m: out, share: big / (n * n) };
  }
  /* The object from a picture with see-through surroundings (rgba, w x h), made to fill 0.85 of a square of `n` on mid grey: red, green and blue one after the other, 0 to 1.
     Returns null when nothing is left of it. */
  function framed(px, w, h, n) {
    var x0 = w, x1 = -1, y0 = h, y1 = -1, x, y, c;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) if (px[4 * (y * w + x) + 3] > 12) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 - x0 < 8 || y1 - y0 < 8) return null;
    var side = Math.max(x1 - x0 + 1, y1 - y0 + 1) / 0.85, k = side / n, ox = (x0 + x1 + 1) / 2 - side / 2, oy = (y0 + y1 + 1) / 2 - side / 2, out = new Float32Array(3 * n * n), many = Math.max(1, Math.ceil(k));
    for (y = 0; y < n; y++) for (x = 0; x < n; x++) {
      var s = [0, 0, 0], q = 0;
      for (var j = 0; j < many; j++) for (var i = 0; i < many; i++) {   // as many looks into each new dot as it has old dots
        var u = ox + (x + (i + 0.5) / many) * k - 0.5, v = oy + (y + (j + 0.5) / many) * k - 0.5, fu = Math.floor(u), fv = Math.floor(v), au = u - fu, av = v - fv;
        for (var t = 0; t < 4; t++) {
          var px0 = fu + (t & 1), py0 = fv + (t >> 1), g = (t & 1 ? au : 1 - au) * (t >> 1 ? av : 1 - av), o = 4 * (py0 * w + px0);
          var a = px0 < 0 || py0 < 0 || px0 >= w || py0 >= h ? 0 : px[o + 3] / 255; for (c = 0; c < 3; c++) s[c] += g * (a ? px[o + c] / 255 * a : 0) + g * (1 - a) * 0.5;
        }
        q++;
      }
      for (c = 0; c < 3; c++) out[c * n * n + y * n + x] = s[c] / q;
    }
    return out;
  }

  /* ---------- the field ----------
     The network gives three square pictures of S x S with C numbers a dot, for the planes xy, xz and yz of a box from -1 to 1. A point in space takes the
     numbers at its shadow on each of them; a small second network turns the three sets into how solid the point is, and its colour. */
  function look(T, C, S, P, n, out) {   // P: n points, three numbers each; out: 3 C numbers a point
    var A = [0, 0, 1], B = [1, 2, 2], i, p, c;
    for (p = 0; p < 3; p++) {
      var base = p * C * S * S;
      for (i = 0; i < n; i++) {
        var u = ((P[3 * i + A[p]] + 1) * S - 1) / 2, v = ((P[3 * i + B[p]] + 1) * S - 1) / 2, x = Math.floor(u), y = Math.floor(v), a = u - x, b = v - y, o = i * 3 * C + p * C;
        var x1 = x + 1, y1 = y + 1, inX0 = x >= 0 && x < S, inX1 = x1 >= 0 && x1 < S, inY0 = y >= 0 && y < S, inY1 = y1 >= 0 && y1 < S;
        var w00 = inX0 && inY0 ? (1 - a) * (1 - b) : 0, w10 = inX1 && inY0 ? a * (1 - b) : 0, w01 = inX0 && inY1 ? (1 - a) * b : 0, w11 = inX1 && inY1 ? a * b : 0;
        var i00 = base + (inY0 ? y : 0) * S + (inX0 ? x : 0), i10 = base + (inY0 ? y : 0) * S + (inX1 ? x1 : 0), i01 = base + (inY1 ? y1 : 0) * S + (inX0 ? x : 0), i11 = base + (inY1 ? y1 : 0) * S + (inX1 ? x1 : 0);
        for (c = 0; c < C; c++) { var q = c * S * S; out[o + c] = w00 * T[i00 + q] + w10 * T[i10 + q] + w01 * T[i01 + q] + w11 * T[i11 + q]; }
      }
    }
    return out;
  }

  /* ---------- the surface ----------
     F: a value at each point of a grid of R x R x R, above zero inside. Every cell of the grid that the surface runs through gets one point, the middle of where it
     crosses the cell's sides, and every side it crosses becomes a face between the four cells round it. The grid's border counts as outside, so the surface is closed. */
  function surface(F, R) {
    var no = new Int32Array(R * R * R).fill(-1), V = [], Q = [], st = [1, R, R * R], i, j, k, e, d;
    function f(i, j, k) { return i <= 0 || j <= 0 || k <= 0 || i >= R - 1 || j >= R - 1 || k >= R - 1 ? Math.min(-1e-3, F[i + j * st[1] + k * st[2]]) : F[i + j * st[1] + k * st[2]]; }
    var g = new Float64Array(8);
    for (k = 0; k + 1 < R; k++) for (j = 0; j + 1 < R; j++) for (i = 0; i + 1 < R; i++) {
      var m = 0; for (e = 0; e < 8; e++) { g[e] = f(i + (e & 1), j + (e >> 1 & 1), k + (e >> 2)); if (g[e] > 0) m |= 1 << e; }
      if (m === 0 || m === 255) continue;
      var s = [0, 0, 0], n = 0;
      for (e = 0; e < 8; e++) for (d = 0; d < 3; d++) {
        var h = e | 1 << d; if (h === e || (g[e] > 0) === (g[h] > 0)) continue;
        var t = g[e] / (g[e] - g[h]); s[0] += (e & 1) + (d === 0 ? t : 0); s[1] += (e >> 1 & 1) + (d === 1 ? t : 0); s[2] += (e >> 2) + (d === 2 ? t : 0); n++;
      }
      no[i + j * st[1] + k * st[2]] = V.length / 3; V.push(i + s[0] / n, j + s[1] / n, k + s[2] / n);
    }
    for (k = 0; k + 1 < R; k++) for (j = 0; j + 1 < R; j++) for (i = 0; i + 1 < R; i++) for (d = 0; d < 3; d++) {
      var at = [i, j, k], u = (d + 1) % 3, w = (d + 2) % 3; if (!at[u] || !at[w]) continue;
      var a = f(i, j, k) > 0, b = f(i + (d === 0), j + (d === 1), k + (d === 2)) > 0; if (a === b) continue;
      var c = i + j * st[1] + k * st[2], q = [no[c - st[u] - st[w]], no[c - st[w]], no[c], no[c - st[u]]]; if (!a) q.reverse();
      Q.push(q[0], q[1], q[2], q[0], q[2], q[3]);
    }
    return { V: Float32Array.from(V), T: Uint32Array.from(Q) };
  }
  /* The largest connected piece of a surface, and how many pieces there were. */
  function largest(M) {
    var n = M.V.length / 3, up = new Int32Array(n), i, cnt = new Map(), best = -1;
    for (i = 0; i < n; i++) up[i] = i;
    function top(x) { while (up[x] !== x) { up[x] = up[up[x]]; x = up[x]; } return x; }
    for (i = 0; i < M.T.length; i += 3) { var a = top(M.T[i]), b = top(M.T[i + 1]), c = top(M.T[i + 2]); up[b] = a; up[top(c)] = a; }
    for (i = 0; i < M.T.length; i += 3) { var r = top(M.T[i]), m = (cnt.get(r) || 0) + 1; cnt.set(r, m); if (best < 0 || m > cnt.get(best)) best = r; }
    var to = new Int32Array(n).fill(-1), V = [], T = [];
    for (i = 0; i < M.T.length; i++) { var x = M.T[i]; if (top(x) !== best) continue; if (to[x] < 0) { to[x] = V.length / 3; V.push(M.V[3 * x], M.V[3 * x + 1], M.V[3 * x + 2]); } T.push(to[x]); }
    return { V: Float32Array.from(V), T: Uint32Array.from(T), pieces: cnt.size };
  }
  /* ---------- from picture to shape ----------
     o.ort      the library that runs networks          o.how       where it runs them, as the library wants it told
     o.net      the big network's file                  o.read      gives the bytes [from, to) of the weights beside it
     o.small    the small network's file                o.image     3 x 512 x 512 numbers from framed()
     o.most     bytes of weights in one part            o.R         points along each side of the grid
     o.say      told what is being done and what was measured          o.ready   called once the device is there
     o.many     groups for the large steps                 o.memory  tells the most memory taken so far, in bytes
     o.keep     given what the next part needs, after each part      o.from    the same, to go on from there
     o.change   may change the weights of a part           o.field, o.grid   given the field and the grid
     Gives the surface in the box from -1 to 1, with a colour at each point. */
  async function make(o) {
    var ort = o.ort, t0 = now(), say = o.say || function () {}, open1 = [], i, k;
    async function made(net, opt) { opt.executionProviders = o.how; opt.enableCpuMemArena = false; opt.enableMemPattern = false; var s = await ort.InferenceSession.create(net, opt); open1.push(s); return s; }
    async function shut(s) { open1.splice(open1.indexOf(s), 1); await s.release(); }
    try {
      var small = await made(o.small, {}), N = open(o.net), have = {}, kinds = {};   // the small one stays open, so the device is kept from part to part
      if (o.ready) o.ready();
      N.nodes.forEach(function (n) { kinds[n.op] = (kinds[n.op] || 0) + 1; });
      say('  steps: ' + Object.keys(kinds).sort(function (a, b) { return kinds[b] - kinds[a]; }).map(function (x) { return x + ' ' + kinds[x]; }).join(', '));
      var th = o.many === 1 ? [0, 0, 0] : thin(N, o.many || 16), parts = plan(N, o.most);
      say('  done in ' + (o.many || 16) + ' groups: ' + th[0] + ' tables and ' + th[2] + ' wide steps, tables left whole: ' + th[1]);
      say('Cut into ' + parts.length + ' part' + (parts.length > 1 ? 's' : '') + ' of up to ' + mb(parts.reduce(function (a, p) { return Math.max(a, p.size); }, 0)) + ' MB');
      have[N.inputs[0].name] = new ort.Tensor('float32', o.image, [1, 3, 512, 512]);
      if (o.from) { Object.keys(o.from.have).forEach(function (x) { var v = o.from.have[x]; have[x] = new ort.Tensor(v.type, v.data, v.dims); }); say('Going on from part ' + (o.from.next + 1)); }
      for (i = o.from ? o.from.next : 0; i < parts.length; i++) {
        var p = parts[i], kind = {}, t = [now()], feed = {}; say('Part ' + (i + 1) + ' of ' + parts.length, (i + 0.2) / parts.length); await rest();
        p.takes.forEach(function (x) { kind[x] = have[x].type; feed[x] = have[x]; });
        var q = part(N, p, kind), w = new Uint8Array(q.size);
        for (k = 0; k < q.runs.length; k++) await o.read(q.runs[k].from, q.runs[k].to, w, q.runs[k].base);
        if (o.change) o.change(N, p, q, w); t.push(now());
        var s = await made(q.net, q.size ? { externalData: [{ path: 'w', data: w }] } : {}); w = q = null; t.push(now());
        var got = await s.run(feed); t.push(now());
        p.gives.forEach(function (x) { have[x] = got[x]; }); await shut(s); s = feed = got = null;
        Object.keys(have).forEach(function (x) { if (!N.outputs.some(function (v) { return v.name === x; }) && !parts.some(function (z, j) { return j > i && z.takes.indexOf(x) >= 0; })) delete have[x]; });
        if (o.keep) { var kept = {}; Object.keys(have).forEach(function (x) { kept[x] = { type: have[x].type, data: have[x].data, dims: Array.from(have[x].dims) }; }); await o.keep({ next: i + 1, have: kept }); kept = null; }
        say('  read ' + sec(t[1] - t[0]) + ', load ' + sec(t[2] - t[1]) + ', run ' + sec(t[3] - t[2]) + (o.memory ? ', memory ' + mb(o.memory()) + ' MB' : ''), (i + 1) / parts.length); await rest();
      }
      var tri = have[N.outputs[0].name], T = tri.data, C = tri.dims[2], S = tri.dims[3], R = o.R, n = R * R * R, F = new Float32Array(n), lo = Infinity, hi = -Infinity, bad = 0, B = 32768; have = null;
      for (i = 0; i < T.length; i++) { var v = T[i]; if (!(Math.abs(v) < 1e30)) bad++; else { if (v < lo) lo = v; if (v > hi) hi = v; } }
      say('Field ' + tri.dims.join(' x ') + ' from ' + lo.toFixed(2) + ' to ' + hi.toFixed(2) + ', network took ' + sec(now() - t0)); if (o.field) await o.field(T); if (bad) throw new Error('The network gave ' + bad + ' numbers that are not usable.');
      t0 = now(); var P = new Float32Array(3 * B), Q = new Float32Array(3 * C * B);
      var ask = async function (m, take) { look(T, C, S, P, m, Q); var r = await small.run({ features: new ort.Tensor('float32', Q.subarray(0, 3 * C * m), [m, 3 * C]) }); take(r.density.data, r.color.data); };
      say('Reading the field at ' + n + ' points');
      for (var a = 0; a < n; a += B) {
        var m = Math.min(B, n - a); for (i = 0; i < m; i++) { var g = a + i; P[3 * i] = 2 * (g % R) / (R - 1) - 1; P[3 * i + 1] = 2 * (Math.floor(g / R) % R) / (R - 1) - 1; P[3 * i + 2] = 2 * Math.floor(g / R / R) / (R - 1) - 1; }
        await ask(m, function (d) { for (i = 0; i < m; i++) F[a + i] = Math.max(-20, Math.min(20, Math.log(d[i] / 25))); });
        if (a / B % 4 === 3) { say('Reading the field', (a + m) / n); await rest(); }
      }
      if (o.grid) await o.grid(F);
      var M = largest(surface(F, R)); if (!M.T.length) throw new Error('The network saw no solid object in this picture.');
      for (i = 0; i < M.V.length; i++) M.V[i] = 2 * M.V[i] / (R - 1) - 1;
      n = M.V.length / 3; M.C = new Float32Array(3 * n);
      for (a = 0; a < n; a += B) { m = Math.min(B, n - a); P.set(M.V.subarray(3 * a, 3 * (a + m))); await ask(m, function (d, c) { M.C.set(c.subarray(0, 3 * m), 3 * a); }); }
      say('Shape of ' + M.T.length / 3 + ' triangles (' + M.pieces + ' piece' + (M.pieces > 1 ? 's' : '') + ' found, the largest kept), ' + sec(now() - t0));
      return M;
    } finally { for (k = open1.length - 1; k >= 0; k--) try { await open1[k].release(); } catch (e) { /* the device may be gone */ } }
  }
  function now() { return performance.now(); }
  function sec(t) { return (t / 1000).toFixed(1) + ' s'; }
  function mb(n) { return (n / 1e6).toFixed(0); }
  function rest() { return new Promise(function (r) { setTimeout(r, 0); }); }   // lets the page draw

  /* The surface as an STL file. */
  function stl(M) {
    var n = M.T.length / 3, b = new ArrayBuffer(84 + 50 * n), d = new DataView(b), i, k, c, o = 84; d.setUint32(80, n, true);
    for (i = 0; i < n; i++, o += 50) {
      var p = [0, 1, 2].map(function (q) { var v = 3 * M.T[3 * i + q]; return [M.V[v], M.V[v + 1], M.V[v + 2]]; }), a = [0, 1, 2].map(function (q) { return p[1][q] - p[0][q]; }), e = [0, 1, 2].map(function (q) { return p[2][q] - p[0][q]; });
      var N = [a[1] * e[2] - a[2] * e[1], a[2] * e[0] - a[0] * e[2], a[0] * e[1] - a[1] * e[0]], l = Math.hypot(N[0], N[1], N[2]) || 1;
      for (k = 0; k < 3; k++) d.setFloat32(o + 4 * k, N[k] / l, true);
      for (c = 0; c < 3; c++) for (k = 0; k < 3; k++) d.setFloat32(o + 12 + 12 * c + 4 * k, p[c][k], true);
    }
    return b;
  }
  return { open: open, thin: thin, plan: plan, part: part, forCut: forCut, tidy: tidy, framed: framed, look: look, fixed: fixed, make: make, sec: sec, mb: mb, surface: surface, largest: largest, stl: stl };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = globalThis.P3D;
