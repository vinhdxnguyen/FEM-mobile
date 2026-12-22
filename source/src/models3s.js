/* FEM Sketch shells and solids: the example structures. Each builder returns a mesh in structured blocks, named places to tap
   (edges and faces), the supports and loads it starts with, and the textbook answers to compare with. No DOM. Units inside: m, N, Pa, kg. */
var FEMSX = (function (F, H) {
  'use strict';
  var PI = Math.PI, sqrt = Math.sqrt, abs = Math.abs;
  var UX = 1, UY = 2, UZ = 4, RX = 8, RY = 16, RZ = 32, ALL = 63, PIN = 7;
  var STEEL = { E: 210e9, nu: 0.3, rho: 7850 };
  var QUAD = typeof process === 'undefined' || !process.env || process.env.FEMS_LINEAR !== '1';
  var B3 = typeof FEM3 !== 'undefined' ? FEM3 : require('./core3d.js');   // sections of beams

  /* ---------- mesh building ---------- */
  function Mesh(kind) { this.kind = kind; this.P = []; this.conn = []; this.emat = []; this.blocks = []; this.key = new Map(); }
  Mesh.prototype.node = function (p) {
    var k = Math.round(p[0] * 1e6) + ',' + Math.round(p[1] * 1e6) + ',' + Math.round(p[2] * 1e6), i = this.key.get(k);
    if (i === undefined) { i = this.P.length / 3; this.P.push(p[0], p[1], p[2]); this.key.set(k, i); }
    return i;
  };
  function lin(n) { var a = []; for (var i = 0; i <= n; i++) a.push(i / n); return a; }
  /* n steps from 0 to 1 whose sizes grow by `ratio` from the first to the last */
  function graded(n, ratio) {
    if (n < 2 || abs(ratio - 1) < 1e-9) return lin(n);
    var q = Math.pow(ratio, 1 / (n - 1)), a = [0], h = 1, s = 0, i;
    for (i = 0; i < n; i++) { s += h; a.push(s); h *= q; }
    for (i = 0; i <= n; i++) a[i] /= s;
    return a;
  }
  /* A sheet of ni x nj shell elements. fn(s, r) gives a point for s, r in 0..1. The normal is (d/ds) x (d/dr). */
  Mesh.prototype.sheet = function (name, S, R, fn, mat, opt) {
    var ni = S.length - 1, nj = R.length - 1, nodes = new Int32Array((ni + 1) * (nj + 1)), i, j, e0 = this.conn.length / 4;
    for (j = 0; j <= nj; j++) for (i = 0; i <= ni; i++) nodes[j * (ni + 1) + i] = this.node(fn(S[i], R[j]));
    for (j = 0; j < nj; j++) for (i = 0; i < ni; i++) { var a = j * (ni + 1) + i; this.conn.push(nodes[a], nodes[a + 1], nodes[a + ni + 2], nodes[a + ni + 1]); this.emat.push(mat); }
    var b = { name: name, dim: [ni, nj], e0: e0, ne: ni * nj, nodes: nodes, mat: mat, wrap: !!(opt && opt.wrap), index: this.blocks.length };
    this.blocks.push(b); return b;
  };
  /* A block of ni x nj x nk bricks. fn(s, r, t) must be right-handed. */
  Mesh.prototype.brick = function (name, S, R, T, fn, mat) {
    var ni = S.length - 1, nj = R.length - 1, nk = T.length - 1, w = ni + 1, sl = w * (nj + 1), nodes = new Int32Array(sl * (nk + 1)), i, j, k, e0 = this.conn.length / 8;
    for (k = 0; k <= nk; k++) for (j = 0; j <= nj; j++) for (i = 0; i <= ni; i++) nodes[k * sl + j * w + i] = this.node(fn(S[i], R[j], T[k]));
    for (k = 0; k < nk; k++) for (j = 0; j < nj; j++) for (i = 0; i < ni; i++) {
      var a = k * sl + j * w + i;
      this.conn.push(nodes[a], nodes[a + 1], nodes[a + w + 1], nodes[a + w], nodes[a + sl], nodes[a + sl + 1], nodes[a + sl + w + 1], nodes[a + sl + w]); this.emat.push(mat);
    }
    var b = { name: name, dim: [ni, nj, nk], e0: e0, ne: ni * nj * nk, nodes: nodes, mat: mat, wrap: false, index: this.blocks.length };
    this.blocks.push(b); return b;
  };
  Mesh.prototype.done = function (mats) {
    return { kind: this.kind, X: Float64Array.from(this.P), conn: Int32Array.from(this.conn), emat: Uint8Array.from(this.emat), mat: mats };
  };

  /* ---------- places to tap ---------- */
  function nodesWhere(model, test) { var out = [], X = model.X; for (var i = 0; i < X.length / 3; i++) if (test(X[3 * i], X[3 * i + 1], X[3 * i + 2])) out.push(i); return out; }
  function nearest(model, x, y, z) { var X = model.X, best = -1, bd = Infinity; for (var i = 0; i < X.length / 3; i++) { var d = (X[3 * i] - x) * (X[3 * i] - x) + (X[3 * i + 1] - y) * (X[3 * i + 1] - y) + (X[3 * i + 2] - z) * (X[3 * i + 2] - z); if (d < bd) { bd = d; best = i; } } return best; }
  /* An edge of a shell model: every element side whose two nodes pass the test. */
  function edge(model, name, test, extra) {
    var X = model.X, c = model.conn, ne = c.length / 4, seen = new Set(), segs = [], set = new Set(), e, k, len = 0;
    function ok(n) { return test(X[3 * n], X[3 * n + 1], X[3 * n + 2]); }
    for (e = 0; e < ne; e++) for (k = 0; k < 4; k++) {
      var a = c[4 * e + k], b = c[4 * e + (k + 1) % 4];
      if (a === b || !ok(a) || !ok(b)) continue;   // a plate of three corners repeats its last node: that side has no length
      var key = a < b ? a + '_' + b : b + '_' + a; if (seen.has(key)) continue; seen.add(key);
      segs.push(a, b); set.add(a); set.add(b); len += Math.hypot(X[3 * a] - X[3 * b], X[3 * a + 1] - X[3 * b + 1], X[3 * a + 2] - X[3 * b + 2]);
    }
    var r = { name: name, type: 'edge', nodes: Array.from(set), segs: segs, size: len, sup: [], loads: [] };
    if (extra) for (var q in extra) r[q] = extra[q];
    return r;
  }
  /* A run of beams as a named place: the nodes along it, one after the other. A force on it is spread along its length. */
  function lineRegion(model, name, nodes, extra) {
    var X = model.X, segs = [], len = 0, i;
    for (i = 0; i + 1 < nodes.length; i++) { var a = nodes[i], b = nodes[i + 1]; segs.push(a, b); len += Math.hypot(X[3 * a] - X[3 * b], X[3 * a + 1] - X[3 * b + 1], X[3 * a + 2] - X[3 * b + 2]); }
    var r = { name: name, type: 'edge', line: true, nodes: nodes.slice(), segs: segs, size: len, sup: [], loads: [] };
    if (extra) for (var q in extra) r[q] = extra[q];
    return r;
  }
  /* A surface of a shell model: whole sheets. up: +1 if a positive pressure should push along the elements' normal, -1 against it. */
  function surface(model, name, blocks, up, extra) {
    var elems = [], set = new Set(), area = 0, i, k;
    blocks.forEach(function (b) { for (i = 0; i < b.ne; i++) { var e = b.e0 + i; elems.push(e); for (k = 0; k < 4; k++) set.add(model.conn[4 * e + k]); } });
    F.shellAreas(model, elems).forEach(function (a) { area += a; });
    var r = { name: name, type: 'face', nodes: Array.from(set), elems: elems, size: area, up: up, sup: [], loads: [] };
    if (extra) for (var q in extra) r[q] = extra[q];
    return r;
  }
  /* The outside faces of a solid model: [element, face] pairs that no other element shares. */
  function outside(model) {
    var c = model.conn, ne = c.length / 8, map = new Map(), e, f, k;
    for (e = 0; e < ne; e++) for (f = 0; f < 6; f++) {
      var n = []; for (k = 0; k < 4; k++) n.push(c[8 * e + F.FACE[f][k]]);
      var key = n.slice().sort(function (a, b) { return a - b; }).join('_');
      if (map.has(key)) map.set(key, null); else map.set(key, [e, f]);
    }
    var out = []; map.forEach(function (v) { if (v) out.push(v); });
    return out;
  }
  /* A face of a solid model: the outside faces whose four nodes pass the test. */
  function sface(model, skin, name, test, extra) {
    var X = model.X, c = model.conn, faces = [], set = new Set(), i, k;
    for (i = 0; i < skin.length; i++) {
      var e = skin[i][0], fc = F.FACE[skin[i][1]], all = true;
      for (k = 0; k < 4 && all; k++) { var n = c[8 * e + fc[k]]; all = test(X[3 * n], X[3 * n + 1], X[3 * n + 2]); }
      if (all) { faces.push(skin[i]); for (k = 0; k < 4; k++) set.add(c[8 * e + fc[k]]); }
    }
    var area = F.solidFace(model, faces, 't', [0, 0, 0], new Float64Array(X.length));
    var r = { name: name, type: 'face', nodes: Array.from(set), faces: faces, size: area, sup: [], loads: [] };
    if (extra) for (var q in extra) r[q] = extra[q];
    return r;
  }
  function near(a, b) { return abs(a - b) < 1e-6; }
  var S_FIX = { k: 'fix', label: 'Fixed', m: ALL }, S_PIN = { k: 'pin', label: 'Pinned', m: PIN };
  function sup(label, m, k) { return { k: k || 'ss', label: label, m: m }; }

  /* ---------- the examples ----------
     Every builder takes (level) with 0 = coarse, 1 = normal, 2 = fine, and returns
     { model, blocks, regions, hold, def: { sup: {region name: key}, loads: [{r, k, v, d}], g }, mats: [{name, E, nu, rho, t}], checks(cfg, res, pick), text } */
  var LIST = [];
  function add(id, title, kind, sub, build, more) { var it = { id: id, title: title, kind: kind, sub: sub, build: build }; if (more) for (var q in more) it[q] = more[q]; LIST.push(it); }
  /* The choices an example offers for its parts, as { key: value }: what is asked for where the example has it, its first choice otherwise. */
  function optionsOf(id, want) {
    var it = LIST.filter(function (x) { return x.id === id; })[0], out = {};
    if (it && it.opts) it.opts.forEach(function (o) { var v = want && want[o.key]; out[o.key] = o.choices.some(function (c) { return c[0] === v; }) ? v : o.choices[0][0]; });
    return out;
  }
  function flexD(m) { return m.E * m.t * m.t * m.t / (12 * (1 - m.nu * m.nu)); }
  function sameSup(cfg, names, key) { for (var i = 0; i < names.length; i++) if ((cfg.sup[names[i]] || 'free') !== key) return false; return true; }
  /* true when the only loads are the ones listed, as region:kind pairs, and the weight is off (or on, when g is true) */
  function placed(cfg) { return (Array.isArray(cfg.pts) && cfg.pts.some(function (p) { return p.v > 0; })) || (Array.isArray(cfg.psup) && cfg.psup.some(function (s) { return !!PSUP[s.k]; })); }
  function onlyLoads(cfg, list, g) {
    if (!!cfg.g !== !!g || placed(cfg)) return false;
    var live = cfg.loads.filter(function (l) { return l.v !== 0; });
    if (live.length !== list.length) return false;
    return list.every(function (s) { return live.some(function (l) { return l.r + ':' + l.k === s; }); });
  }
  function load(cfg, r, k) { for (var i = 0; i < cfg.loads.length; i++) if (cfg.loads[i].r === r && cfg.loads[i].k === k) return cfg.loads[i]; return null; }

  /* 1. Square plate under pressure */
  add('plate', 'Square plate', 'shell', 'Pressure on a 2 m steel plate, 20 mm thick', function (level) {
    var a = 2, n = [8, 16, 24][level], mats = [Object.assign({ name: 'Plate', t: 0.02 }, STEEL)], M = new Mesh('shell');
    var b = M.sheet('Plate', lin(n), lin(n), function (s, r) { return [a * (s - 0.5), a * (r - 0.5), 0]; }, 0), model = M.done(mats), h = a / 2;
    var ssx = sup('Simply supported', PIN | RX), ssy = sup('Simply supported', PIN | RY);   // an edge along y holds the turn about x, and the other way round
    var regions = [
      edge(model, 'Left edge', function (x) { return near(x, -h); }, { sup: [ssx, S_FIX] }),
      edge(model, 'Right edge', function (x) { return near(x, h); }, { sup: [ssx, S_FIX] }),
      edge(model, 'Front edge', function (x, y) { return near(y, -h); }, { sup: [ssy, S_FIX] }),
      edge(model, 'Back edge', function (x, y) { return near(y, h); }, { sup: [ssy, S_FIX] }),
      surface(model, 'Plate', [b], -1, { loads: ['p', 'f'] })];
    var edges = ['Left edge', 'Right edge', 'Front edge', 'Back edge'], centre = nearest(model, 0, 0, 0), mid = nearest(model, -h, 0, 0);
    return { model: model, blocks: M.blocks, regions: regions, hold: [], mats: mats, flat: true,
      def: { sup: { 'Left edge': 'ss', 'Right edge': 'ss', 'Front edge': 'ss', 'Back edge': 'ss' }, loads: [{ r: 'Plate', k: 'p', v: 10e3 }], g: 0 },
      text: 'Thin-plate theory (Timoshenko and Woinowsky-Krieger). The element also bends in shear, so it moves slightly more than the theory.',
      checks: function (cfg, res, pick) {
        var m = cfg.mats[0], D = flexD(m), p = load(cfg, 'Plate', 'p'), out = [];
        if (!p || !onlyLoads(cfg, ['Plate:p'])) return out;
        var ss = sameSup(cfg, edges, 'ss'), cl = sameSup(cfg, edges, 'fix'), q = p.v;
        if (ss || cl) out.push({ label: 'Sag at the centre', fe: -res.U[centre * 6 + 2], ref: (ss ? 0.0040624 : 0.0012653) * q * a * a * a * a / D, unit: 'mm' });
        if (ss) out.push({ label: 'Bending stress at the centre', fe: abs(pick.shell(0, centre, 'sx', -1)), ref: 6 * 0.047886 * q * a * a / (m.t * m.t), unit: 'MPa' });
        if (cl) out.push({ label: 'Bending stress at the middle of an edge', fe: abs(pick.shell(0, mid, 'sx', 1)), ref: 6 * 0.05133 * q * a * a / (m.t * m.t), unit: 'MPa' });
        return out;
      },
      modeChecks: function (cfg) {
        if (!sameSup(cfg, edges, 'ss')) return null;
        var m = cfg.mats[0], D = flexD(m), f = [], i, j;
        for (i = 1; i < 8; i++) for (j = 1; j < 8; j++) f.push(PI / 2 * (i * i + j * j) / (a * a) * sqrt(D / (m.rho * m.t)));
        return f.sort(function (x, y) { return x - y; });
      } };
  });

  /* 2. Stiffened panel, plate and stiffeners all in shell elements */
  add('panel', 'Stiffened panel', 'shell', 'Deck plate with four flat-bar stiffeners under pressure', function (level) {
    var L = 4, s = 0.8, nb = 4, hw = 0.3, W = nb * s, nL = [8, 16, 24][level], np = [4, 6, 8][level], nw = [1, 2, 3][level];
    var mats = [Object.assign({ name: 'Plate', t: 0.012 }, STEEL), Object.assign({ name: 'Stiffeners', t: 0.012 }, STEEL)], M = new Mesh('shell');
    var plate = M.sheet('Plate', lin(nL), lin(np * nb), function (a, r) { return [L * (a - 0.5), W * (r - 0.5), 0]; }, 0), webs = [], k;
    for (k = 0; k < nb; k++) (function (y0) { webs.push(M.sheet('Stiffener ' + (k + 1), lin(nL), lin(nw), function (a, r) { return [L * (a - 0.5), y0, -hw * r]; }, 1)); })(-W / 2 + s * (k + 0.5));
    var model = M.done(mats), ss = sup('Simply supported', UY | UZ), sym = sup('Symmetry (panel repeats)', UY | RX | RZ, 'sym');
    var regions = [
      edge(model, 'Left end', function (x) { return near(x, -L / 2); }, { sup: [ss, S_FIX] }),
      edge(model, 'Right end', function (x) { return near(x, L / 2); }, { sup: [ss, S_FIX] }),
      edge(model, 'Front side', function (x, y) { return near(y, -W / 2); }, { sup: [sym, ss, S_FIX] }),
      edge(model, 'Back side', function (x, y) { return near(y, W / 2); }, { sup: [sym, ss, S_FIX] }),
      surface(model, 'Plate', [plate], -1, { loads: ['p', 'f'] })];
    var atStiff = nearest(model, 0, -s / 2, 0), atBay = nearest(model, 0, 0, 0);
    return { model: model, blocks: M.blocks, regions: regions, hold: [[atBay, UX]], mats: mats,
      def: { sup: { 'Left end': 'ss', 'Right end': 'ss', 'Front side': 'sym', 'Back side': 'sym' }, loads: [{ r: 'Plate', k: 'p', v: 10e3 }], g: 0 },
      text: 'Beam theory for one stiffener with its strip of plate, with shear in the web. The plate between stiffeners dishes a little more, by about q s^4 / (384 D).',
      checks: function (cfg, res) {
        var p = load(cfg, 'Plate', 'p'), out = [], mp = cfg.mats[0], mw = cfg.mats[1];
        if (!p || !onlyLoads(cfg, ['Plate:p']) || !sameSup(cfg, ['Left end', 'Right end'], 'ss') || !sameSup(cfg, ['Front side', 'Back side'], 'sym') || mp.E !== mw.E) return out;
        var E = mp.E, G = E / (2 * (1 + mw.nu)), Af = s * mp.t, Aw = hw * mw.t, zw = -hw / 2, zc = Aw * zw / (Af + Aw);
        var I = s * mp.t * mp.t * mp.t / 12 + Af * zc * zc + mw.t * hw * hw * hw / 12 + Aw * (zw - zc) * (zw - zc), q = p.v;
        var beam = 5 * q * s * L * L * L * L / (384 * E * I) + q * s * L * L / (8 * G * Aw);
        out.push({ label: 'Sag at a stiffener, mid-span', fe: -res.U[atStiff * 6 + 2], ref: beam, unit: 'mm' });
        out.push({ label: 'Sag between stiffeners, mid-span', fe: -res.U[atBay * 6 + 2], ref: beam + q * s * s * s * s / (384 * flexD(mp)), unit: 'mm', loose: true });
        return out;
      } };
  });

  /* 3. Scordelis-Lo roof */
  add('roof', 'Barrel roof', 'shell', 'The Scordelis-Lo roof under its own weight', function (level) {
    var R = 7.62, L = 15.24, phi = 40 * PI / 180, n = [8, 16, 24][level], RHO = 4309 / (9.81 * 0.0762), mats = [{ name: 'Roof', E: 20.68e9, nu: 0, rho: +RHO.toFixed(1), t: 0.0762 }], M = new Mesh('shell'), z0 = R * Math.cos(phi);
    var b = M.sheet('Roof', lin(n), lin(n), function (s, r) { var p = phi * (2 * r - 1); return [L * (s - 0.5), R * Math.sin(p), R * Math.cos(p) - z0]; }, 0), model = M.done(mats);
    var dia = sup('Rigid end wall', UY | UZ), y1 = R * Math.sin(phi);
    var regions = [
      edge(model, 'Left end', function (x) { return near(x, -L / 2); }, { sup: [dia, S_PIN, S_FIX] }),
      edge(model, 'Right end', function (x) { return near(x, L / 2); }, { sup: [dia, S_PIN, S_FIX] }),
      edge(model, 'Front side', function (x, y) { return near(y, -y1); }, { sup: [S_PIN, S_FIX], loads: ['f'] }),
      edge(model, 'Back side', function (x, y) { return near(y, y1); }, { sup: [S_PIN, S_FIX], loads: ['f'] }),
      surface(model, 'Roof', [b], -1, { loads: ['p'] })];
    var crown = nearest(model, 0, 0, R - z0), free = nearest(model, 0, y1, 0);
    return { model: model, blocks: M.blocks, regions: regions, hold: [[crown, UX]], mats: mats,
      def: { sup: { 'Left end': 'ss', 'Right end': 'ss' }, loads: [], g: 1 },
      text: 'A standard test for shell elements (Scordelis and Lo 1964; MacNeal and Harder 1985): radius 7.62 m, length 15.24 m, 76.2 mm thick. The density is set so that the roof weighs the 4309 Pa per square metre of that test.',
      checks: function (cfg, res) {
        var m = cfg.mats[0], out = [];
        if (!onlyLoads(cfg, [], true) || !sameSup(cfg, ['Left end', 'Right end'], 'ss') || !sameSup(cfg, ['Front side', 'Back side'], 'free') || m.nu !== 0 || abs(m.t - 0.0762) > 1e-9) return out;
        out.push({ label: 'Drop at the middle of a free side', fe: -res.U[free * 6 + 2], ref: 0.3024 * 0.3048 * (m.rho * 9.81 * m.t / 4309) * (20.68e9 / m.E), unit: 'mm' });
        return out;
      } };
  });

  /* 4. Cylindrical tank full of sea water */
  add('tank', 'Water tank', 'shell', 'Steel cylinder, 10 m across, full of sea water', function (level) {
    var a = 5, d = 20, gam = 1025 * 9.81, nc = [24, 40, 48][level], nz = [18, 28, 36][level], h1 = [0.2, 0.1, 0.08][level];
    var mats = [Object.assign({ name: 'Wall', t: 0.04 }, STEEL)], M = new Mesh('shell'), lo = 1.0000001, hi = 3, i, r, zs;
    for (i = 0; i < 100; i++) { r = (lo + hi) / 2; if (h1 * (Math.pow(r, nz) - 1) / (r - 1) > d) hi = r; else lo = r; }
    zs = graded(nz, Math.pow(r, nz - 1));
    var b = M.sheet('Wall', lin(nc), zs, function (s, t) { return [a * Math.cos(2 * PI * s), a * Math.sin(2 * PI * s), d * t]; }, 0, { wrap: true }), model = M.done(mats);
    var regions = [
      edge(model, 'Base', function (x, y, z) { return near(z, 0); }, { sup: [S_FIX, S_PIN] }),
      edge(model, 'Top rim', function (x, y, z) { return near(z, d); }, { sup: [S_PIN, S_FIX] }),
      surface(model, 'Wall', [b], 1, { loads: ['h', 'p'], axis: 2 })];
    var arc = 2 * a * Math.sin(PI / nc), base = nearest(model, a, 0, 0), col = [];
    for (i = 0; i <= nz; i++) col.push(nearest(model, a, 0, d * zs[i]));
    return { model: model, blocks: M.blocks, regions: regions, hold: [], mats: mats, facets: nc,
      def: { sup: { Base: 'fix' }, loads: [{ r: 'Wall', k: 'h', v: gam, top: d }], g: 0 },
      text: 'Thin-shell theory for a tank wall built in at the base (Timoshenko and Woinowsky-Krieger). The wall bulges just above the base, where it also bends hardest.',
      checks: function (cfg, res, pick) {
        var hl = load(cfg, 'Wall', 'h'), m = cfg.mats[0], out = [];
        if (!hl || !onlyLoads(cfg, ['Wall:h']) || (cfg.sup.Base || 'free') !== 'fix' || (cfg.sup['Top rim'] || 'free') !== 'free' || abs((hl.top === undefined ? d : hl.top) - d) > 1e-9) return out;
        var g = hl.v, h = m.t, beta = Math.pow(3 * (1 - m.nu * m.nu) / (a * a * h * h), 0.25), delta = g * d * a * a / (m.E * h), best = 0, x, k;
        for (k = 0; k <= 4000; k++) { x = d * k / 4000; best = Math.max(best, delta * (1 - x / d - Math.exp(-beta * x) * (Math.cos(beta * x) + (1 - 1 / (beta * d)) * Math.sin(beta * x)))); }
        var fe = 0; for (k = 0; k < col.length; k++) fe = Math.max(fe, res.U[col[k] * 6]);
        out.push({ label: 'Largest bulge of the wall', fe: fe, ref: best, unit: 'mm' });
        out.push({ label: 'Bending moment at the base', fe: abs(res.R[base * 6 + 4]) / arc, ref: g * a * d * h * (1 - 1 / (beta * d)) / sqrt(12 * (1 - m.nu * m.nu)), unit: 'kNm/m' });
        out.push({ label: 'Hoop stress at mid-height', fe: abs(pick.shell(0, col[pick.nearIndex(col, 2, d / 2)], 'sx', 0)), ref: g * (d - model.X[3 * col[pick.nearIndex(col, 2, d / 2)] + 2]) * a / h, unit: 'MPa' });
        return out;
      } };
  });

  /* 5. Box girder, sized like a floater's pontoon */
  add('box', 'Box girder', 'shell', 'Hollow steel box, 12.5 x 7 m, built in at one end', function (level) {
    var L = 40, B = 12.5, H = 7, nL = [8, 16, 24][level], nB = [4, 6, 10][level], nH = [2, 4, 6][level];
    var mats = [Object.assign({ name: 'Walls', t: 0.04 }, STEEL), Object.assign({ name: 'End plate', t: 0.04 }, STEEL)], M = new Mesh('shell');
    var top = M.sheet('Top', lin(nL), lin(nB), function (s, r) { return [L * s, B * (r - 0.5), H / 2]; }, 0);
    var bot = M.sheet('Bottom', lin(nL), lin(nB), function (s, r) { return [L * s, B * (r - 0.5), -H / 2]; }, 0);
    var w1 = M.sheet('Back wall', lin(nL), lin(nH), function (s, r) { return [L * s, B / 2, H * (r - 0.5)]; }, 0);
    var w2 = M.sheet('Front wall', lin(nL), lin(nH), function (s, r) { return [L * s, -B / 2, H * (r - 0.5)]; }, 0);
    var end = M.sheet('End plate', lin(nB), lin(nH), function (s, r) { return [L, B * (s - 0.5), H * (r - 0.5)]; }, 1), model = M.done(mats);
    var ring = edge(model, 'Free end', function (x, y, z) { return near(x, L) && (near(abs(y), B / 2) || near(abs(z), H / 2)); }, { loads: ['q'], axis: 0 });
    /* a twisting moment goes in as a steady shear flow round the end, T / (2 x enclosed area) per metre */
    ring.torque = function (Fv, T) {
      var q = T / (2 * B * H), X = model.X, sg = ring.segs, i;
      for (i = 0; i < sg.length; i += 2) {
        var p = sg[i], r = sg[i + 1], my = (X[3 * p + 1] + X[3 * r + 1]) / 2, mz = (X[3 * p + 2] + X[3 * r + 2]) / 2, len = Math.hypot(X[3 * p + 1] - X[3 * r + 1], X[3 * p + 2] - X[3 * r + 2]), ty, tz;
        if (near(abs(my), B / 2)) { ty = 0; tz = my > 0 ? 1 : -1; } else { ty = mz > 0 ? -1 : 1; tz = 0; }   // anticlockwise seen from +x
        var f = q * len / 2; Fv[p * 6 + 1] += ty * f; Fv[p * 6 + 2] += tz * f; Fv[r * 6 + 1] += ty * f; Fv[r * 6 + 2] += tz * f;
      }
    };
    var regions = [
      edge(model, 'Built-in end', function (x) { return near(x, 0); }, { sup: [S_FIX, S_PIN] }),
      ring,
      surface(model, 'End plate', [end], 1, { loads: ['f'] }),
      surface(model, 'Top', [top], -1, { loads: ['p'] }),
      surface(model, 'Bottom', [bot], 1, { loads: ['p'] })];
    var cs = [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(function (c) { return nearest(model, L, c[0] * B / 2, c[1] * H / 2); });
    return { model: model, blocks: M.blocks, regions: regions, hold: [], mats: mats,
      def: { sup: { 'Built-in end': 'fix' }, loads: [{ r: 'End plate', k: 'f', v: 1e6, d: [0, 0, -1] }, { r: 'Free end', k: 'q', v: 0 }], g: 0 },
      text: 'Beam theory with shear in the two side walls, and thin-wall (Bredt) theory for twist. The shell model moves about 3 % more in bending because the wide plates do not carry stress evenly.',
      checks: function (cfg, res) {
        var out = [], m = cfg.mats[0], t = m.t, G = m.E / (2 * (1 + m.nu)), f = load(cfg, 'End plate', 'f'), q = load(cfg, 'Free end', 'q');
        if ((cfg.sup['Built-in end'] || 'free') !== 'fix' || cfg.g || placed(cfg)) return out;
        var live = cfg.loads.filter(function (l) { return l.v !== 0; });
        if (live.length === 1 && live[0] === f && f.d[2] === -1) {
          var I = 2 * B * t * H * H / 4 + 2 * t * H * H * H / 12 + 2 * B * t * t * t / 12, P = f.v;
          out.push({ label: 'Drop of the free end', fe: -(res.U[cs[0] * 6 + 2] + res.U[cs[1] * 6 + 2] + res.U[cs[2] * 6 + 2] + res.U[cs[3] * 6 + 2]) / 4, ref: P * L * L * L / (3 * m.E * I) + P * L / (G * 2 * H * t), unit: 'mm' });
        }
        if (live.length === 1 && live[0] === q) {
          var J = 4 * B * B * H * H * t / (2 * (B + H));
          out.push({ label: 'Twist of the free end', fe: ((res.U[cs[0] * 6 + 2] + res.U[cs[1] * 6 + 2]) / 2 - (res.U[cs[2] * 6 + 2] + res.U[cs[3] * 6 + 2]) / 2) / B * 1000, ref: q.v * L / (G * J) * 1000, unit: 'mrad' });
        }
        return out;
      } };
  });

  /* 6. Turbine blade: a hollow shell with a NACA four-digit section, one shear web, taper and twist */
  /* The outline of a NACA four-digit section with a closed trailing edge, for a chord of 1: xc runs from the nose (0) to the tail (1).
     m: largest camber, p: where it sits, tk: thickness, all as parts of the chord. Returns [x, z] on the upper (up = 1) or lower side. */
  function naca4(m, p, tk, xc, up) {
    var yt = 5 * tk * (0.2969 * sqrt(xc) - 0.1260 * xc - 0.3516 * xc * xc + 0.2843 * xc * xc * xc - 0.1036 * xc * xc * xc * xc), yc = 0, dy = 0;
    if (m > 0 && p > 0) {
      if (xc < p) { yc = m / (p * p) * (2 * p * xc - xc * xc); dy = 2 * m / (p * p) * (p - xc); }
      else { yc = m / ((1 - p) * (1 - p)) * (1 - 2 * p + 2 * p * xc - xc * xc); dy = 2 * m / ((1 - p) * (1 - p)) * (p - xc); }
    }
    var th = Math.atan(dy), sg = up ? 1 : -1;
    return [xc - sg * yt * Math.sin(th), yc + sg * yt * Math.cos(th)];
  }
  var BLADE = { L: 20, c0: 2.4, c1: 0.8, tw: 12, m: 0.04, p: 0.4, tk: 0.18, web: 0.3 };   // span, chord at root and tip (m), twist at the root (degrees, none at the tip), NACA 4418, web at 30 % of the chord
  /* The shape of the blade of the IEA 15 MW reference turbine, in the units of BLADE (the wind turbine grows them by its scales): a round
     root, as wide as the chord there, for the first 2 % of the span, a blend from the round root to the thickest airfoil, half as thick
     as it is wide, by 15 %, then thinner airfoils out to the tip; the chord widest at 23 % of the span. From the report of the turbine
     (IEA Wind TCP Task 37, NREL/TP-5000-75698, 2020): root 5.20 m across, round for 2.34 m, the 50 % airfoil reached at 17.55 m, the
     largest chord 5.77 m at 27.2 m (Table 2-1 and section 2.1), and the relative thickness of the airfoils placed along the span
     (FFA-W3-500 at 15 %, -360 at 25 %, -330 at 33 %, -301 at 44 %, -270 at 54 %, -241 at 64 % and -211 from 77 % to the tip). The
     tip chord, the camber and the twist stay those of BLADE: the report gives no number for them. */
  var IEA15 = { round: 0.02, blend: 0.15, chord: [[0, 5.2 / 2.4], [27.2 / 117, 5.77 / 2.4], [1, 0.8]],
    tk: [[0.15, 0.5], [0.25, 0.36], [0.33, 0.33], [0.44, 0.301], [0.54, 0.27], [0.64, 0.241], [0.77, 0.211], [1, 0.211]] };
  function interp(tab, r) {
    if (r <= tab[0][0]) return tab[0][1];
    for (var i = 1; i < tab.length; i++) if (r <= tab[i][0]) return tab[i - 1][1] + (tab[i][1] - tab[i - 1][1]) * (r - tab[i - 1][0]) / (tab[i][0] - tab[i - 1][0]);
    return tab[tab.length - 1][1];
  }
  /* how far a section of a shaped blade has gone from the round root to the airfoil: 0 on the round part, 1 from the end of the blend */
  function airfoilShare(pf, r) { var u = Math.max(0, Math.min(1, (r - pf.round) / (pf.blend - pf.round))); return u * u * (3 - 2 * u); }
  /* a point of the blade: r along the span (0 root, 1 tip), xc along the chord, on the upper or the lower side. The blade turns about the web line.
     With a shape pf (IEA15) the section is a blend of a circle as wide as the chord and the airfoil, and the blade turns about the middle
     of the circle at the root, moving to the web line as the airfoil takes over. A point of the circle goes by its angle round the
     outline: a third of the way round at the web line, so that the steps between the stations are even round the circle. */
  function bladePt(r, xc, up, pf) {
    var B = BLADE;
    if (!pf) {
      var c = B.c0 + (B.c1 - B.c0) * r, a = B.tw * (1 - r) * PI / 180, q = naca4(B.m, B.p, B.tk, xc, up), y = (q[0] - B.web) * c, z = q[1] * c;
      return [B.L * r, y * Math.cos(a) + z * Math.sin(a), -y * Math.sin(a) + z * Math.cos(a)];
    }
    var w = airfoilShare(pf, r), cc = interp(pf.chord, r), aa = B.tw * (1 - r) * PI / 180, af = naca4(B.m, B.p, interp(pf.tk, r), xc, up);
    var th = PI * (xc <= B.web ? sqrt(xc / B.web) / 3 : 1 / 3 + 2 / 3 * (xc - B.web) / (1 - B.web)), sg = up ? 1 : -1;
    var px = (1 - w) * (0.5 - 0.5 * Math.cos(th)) + w * af[0], pz = (1 - w) * sg * 0.5 * Math.sin(th) + w * af[1], yy = (px - (0.5 * (1 - w) + B.web * w)) * cc, zz = pz * cc;
    return [B.L * r, yy * Math.cos(aa) + zz * Math.sin(aa), -yy * Math.sin(aa) + zz * Math.cos(aa)];
  }
  /* the rows of a shaped blade along its span: nL steps, with a row at the end of the round root, at the end of the blend and at the widest chord */
  function bladeRows(pf, nL) {
    var cut = [0, pf.round, pf.blend, pf.chord[1][0], 1], len = [], n = [], i, j, used = 0, rows = [0];
    for (i = 0; i < 4; i++) { len.push(cut[i + 1] - cut[i]); n.push(Math.max(1, Math.floor(len[i] * nL))); used += n[i]; }
    while (used < nL) { var b = 0; for (i = 1; i < 4; i++) if (len[i] / n[i] > len[b] / n[b]) b = i; n[b]++; used++; }
    for (i = 0; i < 4; i++) for (j = 1; j <= n[i]; j++) rows.push(j === n[i] ? cut[i + 1] : cut[i] + len[i] * j / n[i]);
    return rows;
  }
  /* chord stations from the tail to the nose, with the web on one of them and smaller steps round the nose */
  function bladeStations(n) {
    var nb = Math.max(2, Math.round(n / 3)), na = n - nb, xs = [], i;
    for (i = 0; i < na; i++) xs.push(1 - (1 - BLADE.web) * i / na);
    for (i = 0; i <= nb; i++) xs.push(BLADE.web * (1 - i / nb) * (1 - i / nb));
    return { xs: xs, web: na };
  }
  /* Beam theory for the blade under a force P at the tip, straight down: the drop of the tip.
     Each section is a thin wall (skin and web) with its own stiffness against bending in both directions; the sum runs along the span. */
  function bladeBeam(P, skin, web, G) {
    var B = BLADE, NS = 200, NC = 120, sum = 0, k, i, pf = G && G.pf;
    for (k = 0; k < NS; k++) {
      var r = (k + 0.5) / NS, pts = [], seg = [], A = 0, Sy = 0, Sz = 0, Jyy = 0, Jzz = 0, Jyz = 0;
      for (i = 0; i <= NC; i++) pts.push(bladePt(r, 1 - i / NC, true, pf));
      for (i = 1; i <= NC; i++) pts.push(bladePt(r, i / NC, false, pf));
      for (i = 0; i + 1 < pts.length; i++) seg.push([pts[i], pts[i + 1], skin.E * skin.t]);
      seg.push([bladePt(r, B.web, true, pf), bladePt(r, B.web, false, pf), web.E * web.t]);
      seg.forEach(function (g) {
        var dy = g[1][1] - g[0][1], dz = g[1][2] - g[0][2], l = Math.hypot(dy, dz), w = g[2] * l, my = (g[0][1] + g[1][1]) / 2, mz = (g[0][2] + g[1][2]) / 2;
        A += w; Sy += w * my; Sz += w * mz; Jyy += w * (my * my + dy * dy / 12); Jzz += w * (mz * mz + dz * dz / 12); Jyz += w * (my * mz + dy * dz / 12);
      });
      var cy = Sy / A, cz = Sz / A; Jyy -= A * cy * cy; Jzz -= A * cz * cz; Jyz -= A * cy * cz;
      var arm = B.L * (1 - r);
      sum += P * arm * arm / (Jzz - Jyz * Jyz / Jyy) * B.L / NS;
    }
    return G ? sum * Math.pow(G.sL / G.sc, 3) : sum;   // a longer span grows the drop with its cube, a larger section shrinks it the same way
  }
  var GLASS = { E: 25e9, nu: 0.3, rho: 1900 }, BLADE_N = [6, 12, 16], BLADE_NL = [16, 40, 56], BLADE_NW = [2, 3, 4];   // a glass-fibre laminate; elements round half the section, along the span and across the web at the three levels
  /* The two skins and the web of one blade as three sheets (materials 0, 0 and 1). put(p) moves a point of the blade to its place; without it the blade lies along x.
     pf: the shape of the blade, if it is not the plain one of BLADE. */
  function bladeSheets(M, level, put, names, pf) {
    var B = BLADE, n = BLADE_N[level], nL = BLADE_NL[level], nw = BLADE_NW[level], xs = bladeStations(n).xs, to = put || function (p) { return p; }, R = pf ? bladeRows(pf, nL) : lin(nL);
    function at(s) { return xs[Math.round(s * n)]; }
    var up = M.sheet(names[0], lin(n), R, function (s, r) { return to(bladePt(r, at(s), true, pf)); }, 0);
    var lo = M.sheet(names[1], lin(n), R, function (s, r) { return to(bladePt(r, at(1 - s), false, pf)); }, 0);
    var web = M.sheet(names[2], lin(nw), R, function (s, r) { var a = bladePt(r, B.web, false, pf), b = bladePt(r, B.web, true, pf); return to([a[0], a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s]); }, 1);
    return { up: up, lo: lo, web: web, n: n, nL: nL, nw: nw, xs: xs };
  }
  add('blade', 'Turbine blade', 'shell', 'Hollow blade with a NACA 4418 section, 20 m long, built in at the root', function (level) {
    var B = BLADE, mats = [Object.assign({ name: 'Skin', t: 0.012 }, GLASS), Object.assign({ name: 'Web', t: 0.012 }, GLASS)], M = new Mesh('shell');
    var sh = bladeSheets(M, level, null, ['Upper skin', 'Lower skin', 'Web']), up = sh.up, lo = sh.lo;
    var model = M.done(mats);
    var regions = [
      edge(model, 'Root', function (x) { return near(x, 0); }, { sup: [S_FIX, S_PIN] }),
      edge(model, 'Tip', function (x) { return near(x, B.L); }, { loads: ['f'] }),
      surface(model, 'Upper skin', [up], -1, { loads: ['p'] }),
      surface(model, 'Lower skin', [lo], -1, { loads: ['p'] })];
    var tip = nodesWhere(model, function (x) { return near(x, B.L); });
    return { model: model, blocks: M.blocks, regions: regions, hold: [], mats: mats, heat: [0.4, 1000, 12e-6],   // a glass-fibre laminate conducts heat poorly
      def: { sup: { Root: 'fix' }, loads: [{ r: 'Tip', k: 'f', v: 2e3, d: [0, 0, -1] }, { r: 'Lower skin', k: 'p', v: 0 }], g: 0 },
      text: 'A simple blade, not a real one: the same NACA 4418 section from root to tip, the chord narrowing from 2.4 m to 0.8 m, 12 degrees of twist at the root and none at the tip, and one shear web at 30 % of the chord. The check is beam theory with the bending stiffness of each thin-walled section; the shell model moves a little more because its walls also shear and the section can change shape.',
      checks: function (cfg, res) {
        var out = [], f = load(cfg, 'Tip', 'f');
        if ((cfg.sup.Root || 'free') !== 'fix' || cfg.g || placed(cfg) || !f) return out;
        var live = cfg.loads.filter(function (l) { return l.v !== 0; });
        if (live.length === 1 && live[0] === f && f.d[0] === 0 && f.d[1] === 0 && f.d[2] === -1) {
          var drop = 0; tip.forEach(function (i) { drop -= res.U[i * 6 + 2]; });
          out.push({ label: 'Drop of the tip', fe: drop / tip.length, ref: bladeBeam(f.v, cfg.mats[0], cfg.mats[1]), unit: 'mm' });
        }
        return out;
      } };
  });

  /* A tower with a nacelle: the lower part in shell elements, the upper part as beams with the same tube section,
     tied to the top ring of the shell part by a joint, and the nacelle as a mass on the top node. */
  var TOWER = { H: 40, split: 12, D: 2.4, t: 0.024, mass: 30e3, push: 50e3 };
  add('tower', 'Tower with nacelle', 'shell', 'Steel tube, 40 m: meshed below, a beam above, a 30 t nacelle on top', function (level) {
    var T = TOWER, nc = [16, 24, 32][level], nz = [8, 14, 20][level], nb = [4, 8, 12][level], r = (T.D - T.t) / 2;
    var mats = [Object.assign({ name: 'Lower wall', t: T.t }, STEEL), Object.assign({ name: 'Upper tube', t: T.t }, STEEL)], M = new Mesh('shell');
    var b = M.sheet('Lower wall', lin(nc), lin(nz), function (s, t) { return [r * Math.cos(2 * PI * s), r * Math.sin(2 * PI * s), T.split * t]; }, 0, { wrap: true }), model = M.done(mats);
    var ring = nodesWhere(model, function (x, y, z) { return near(z, T.split); }), foot = F.addNode(model, [0, 0, T.split]), jt = F.joint(model, foot, ring), line = [foot], i;
    for (i = 1; i <= nb; i++) { var n = F.addNode(model, [0, 0, T.split + (T.H - T.split) * i / nb]); model.lines.push({ kind: 'beam', a: line[line.length - 1], b: n, sec: B3.tube(T.D, T.t), E: STEEL.E, nu: STEEL.nu, rho: STEEL.rho, up: [1, 0, 0] }); line.push(n); }
    var top = line[nb]; model.points = [{ n: top, m: T.mass }];
    var regions = [
      edge(model, 'Base', function (x, y, z) { return near(z, 0); }, { sup: [S_FIX, S_PIN] }),
      surface(model, 'Lower wall', [b], 1, { loads: ['f'], axis: 2 }),
      lineRegion(model, 'Upper tube', line, { loads: ['f'] })];
    var side = nearest(model, r, 0, T.split / 2);
    function sec(cfg) { return B3.tube(2 * r + cfg.mats[1].t, cfg.mats[1].t); }   // the wall keeps its middle line, as the meshed part does
    /* the beams follow the material and the wall of 'Upper tube' */
    function sync(cfg) { var m = cfg.mats[1], sc = sec(cfg); model.lines.forEach(function (l) { if (l.kind === 'beam') { l.E = m.E; l.nu = m.nu; l.rho = m.rho; l.sec = sc; } }); }
    function alike(cfg) { var a = cfg.mats[0], c = cfg.mats[1]; return a.E === c.E && a.nu === c.nu && a.t === c.t && a.rho === c.rho; }
    /* the push on the top node, when that is all that loads the tower: [size, unit direction] */
    function push(cfg) {
      if (cfg.g || cfg.loads.some(function (l) { return l.v; }) || (cfg.psup && cfg.psup.length) || !cfg.pts || cfg.pts.length !== 1) return null;
      var p = cfg.pts[0]; if (p.t !== 'n' || !Array.isArray(p.d) || !(p.v > 0) || abs(p.at[2] - T.H) > 1e-6 || abs(p.at[0]) + abs(p.at[1]) > 1e-6) return null;
      var dl = Math.hypot(p.d[0], p.d[1], p.d[2]); if (abs(p.d[2]) > 1e-9 * dl) return null;
      return [p.v, [p.d[0] / dl, p.d[1] / dl, 0]];
    }
    return { model: model, blocks: M.blocks, regions: regions, hold: [], mats: mats, facets: nc, sync: sync, joint: jt, top: top, foot: foot,
      def: { sup: { Base: 'fix' }, loads: [], g: 0, pts: [{ t: 'n', at: [0, 0, T.H], v: T.push, d: [1, 0, 0] }] },
      text: 'Beam theory for a tube built in at its foot, with shear. The lower 12 m are meshed in shell elements; the upper 28 m are beams, drawn as the tube they stand for. A rigid joint ties the beam to the top ring of the meshed part.',
      checks: function (cfg, res, pick) {
        var ps = push(cfg), out = [];
        if (!ps || (cfg.sup.Base || 'free') !== 'fix' || !alike(cfg)) return out;
        var m = cfg.mats[0], sc = sec(cfg), G = m.E / (2 * (1 + m.nu)), P = ps[0], u = ps[1];
        out.push({ label: 'Movement of the tower top', fe: res.U[top * 6] * u[0] + res.U[top * 6 + 1] * u[1], ref: P * T.H * T.H * T.H / (3 * m.E * sc.Iy) + P * T.H / (G * sc.Asz), unit: 'mm' });
        var jf = F.jointForces(model, res.U, jt);
        out.push({ label: 'Bending moment through the joint', fe: Math.hypot(jf.m[0], jf.m[1]), ref: P * (T.H - T.split), unit: 'kNm' });
        if (abs(u[0]) > 0.999) out.push({ label: 'Stress along the wall, 6 m up on the side pushed toward', fe: abs(pick.shell(0, side, 'sy', 0)), ref: P * (T.H - model.X[3 * side + 2]) * r / sc.Iy, unit: 'MPa' });
        return out;
      },
      modeChecks: function (cfg) {
        if ((cfg.sup.Base || 'free') !== 'fix' || !alike(cfg) || (cfg.psup && cfg.psup.length)) return null;
        var m = cfg.mats[0], sc = sec(cfg), f = sqrt(3 * m.E * sc.Iy / (T.H * T.H * T.H * (T.mass + 33 / 140 * m.rho * sc.A * T.H))) / (2 * PI);
        return [f, f];   // the first bending mode, once each way: the nacelle on the tower as a spring, with a share of the tower's own mass
      } };
  });

  /* 7. Turbine rotor: three of the blades on a solid hub. The hub is a three-sided block of steel, meshed in solid cells that the
     shell model carries beside its own mesh (model.solids). Each blade ends in a root fitting, a short steel sleeve that widens from the
     blade's outline to one whole side of the hub. The rim of a fitting shares the nodes round its side of the hub, and a seam ties it
     to the cells under it, so the fitting cannot hinge on the hub. The rotor turns about y; blade 1 points up (z). */
  var ROTOR = { Rh: 0.8, D: 0.8, Lt: 0.8, shift: 0.47 };   // from the axis to a side of the hub, the hub's length along the axis, the length of a root fitting, and how far a blade is moved along its chord to sit in the middle of its side (m)
  /* The mesh of a rotor, put into M: three blades, their root fittings (material 2) and the cells of the hub.
     G.sL and G.sc scale the span of a blade and its section; the hub and the fittings grow with the section. G.o is the middle of the hub.
     G.pf: the shape of the blades (IEA15), if not the plain one; G.hub: { Rh, D, Lt } in metres, if the hub is not the one that grows with the section. */
  function rotorMesh(M, level, G) {
    var B = BLADE, Q = ROTOR, sL = G.sL, sc = G.sc, O = G.o, pf = G.pf, Hb = G.hub, Rh = Hb ? Hb.Rh : Q.Rh * sc, D = Hb ? Hb.D : Q.D * sc, Lt = Hb ? Hb.Lt : Q.Lt * sc, shift = pf ? 0 : Q.shift * sc, Wd = 2 * sqrt(3) * Rh, n = BLADE_N[level], q = [2, 4, 6][level], m = n - q, nc = [2, 3, 4][level], h = m / 2;
    function ang(k) { return 2 * PI * k / 3; }
    /* a point given by its distance from the axis, its place along the side (u) and along the axis (v), on the side of blade k */
    function at(k, rad, u, v) { var f = ang(k), c = Math.cos(f), sn = Math.sin(f); return [rad * sn + u * c + O[0], v + O[1], rad * c - u * sn + O[2]]; }
    function put(k) { return function (p) { return at(k, Rh + Lt + p[0] * sL, p[1] * sc - shift, p[2] * sc); }; }
    /* the edge of a side of the drum, walked the same way round as the blade's outline: from the middle of the tail end, over the front, round the nose end and back along the rear */
    function rim(i) {
      var hq = q / 2, j;
      if (i <= hq) return [Wd / 2, D * i / q];
      if (i <= hq + m) { j = i - hq; return [Wd / 2 - Wd * j / m, D / 2]; }
      if (i <= n) { j = i - hq - m; return [-Wd / 2, D / 2 - D * j / q]; }
      i -= n;
      if (i <= hq) return [-Wd / 2, -D * i / q];
      if (i <= hq + m) { j = i - hq; return [-Wd / 2 + Wd * j / m, -D / 2]; }
      j = i - hq - m; return [Wd / 2, -D / 2 + D * j / q];
    }
    var winds = [], k, xs = null;
    for (k = 0; k < 3; k++) {
      var sh = bladeSheets(M, level, put(k), ['Blade ' + (k + 1) + ' upper skin', 'Blade ' + (k + 1) + ' lower skin', 'Blade ' + (k + 1) + ' web'], pf);
      winds.push(sh.lo); xs = sh.xs;
    }
    function root(i) { return i <= n ? bladePt(0, xs[i], true, pf) : bladePt(0, xs[2 * n - i], false, pf); }
    /* the twist turns the root's outline against the drum, so the walk round the side starts where the two line up best */
    var turn = 0, best = Infinity, o, i;
    for (o = -q; o <= q; o++) {
      var sum = 0;
      for (i = 0; i < 2 * n; i++) { var p0 = root(i), e0 = rim(((i + o) % (2 * n) + 2 * n) % (2 * n)); sum += (e0[0] - p0[1] * sc + shift) * (e0[0] - p0[1] * sc + shift) + (e0[1] - p0[2] * sc) * (e0[1] - p0[2] * sc); }
      if (sum < best - 1e-12) { best = sum; turn = o; }
    }
    function fitting(k) {
      return function (s, r) {
        var i = Math.round(s * 2 * n) % (2 * n), p = root(i), e = rim(((i + turn) % (2 * n) + 2 * n) % (2 * n)), u1 = p[1] * sc - shift, v1 = p[2] * sc;
        return r === 1 ? put(k)(p) : at(k, Rh + Lt * r, e[0] + (u1 - e[0]) * r, e[1] + (v1 - e[1]) * r);
      };
    }
    var fits = []; for (k = 0; k < 3; k++) fits.push(M.sheet('Root fitting ' + (k + 1), lin(2 * n), lin(nc), fitting(k), 2));
    /* the hub: a three-sided block cut into three four-sided parts that meet on the axis, q cells long. Its nodes round each side
       are the nodes of that side's fitting. */
    function part(k) {
      var a = at(k, Rh, Wd / 2, 0), b = at((k + 1) % 3, Rh, 0, 0), c = [O[0], O[1], O[2]], d = at(k, Rh, 0, 0);
      return function (s, r) { var o = []; for (var j = 0; j < 3; j++) o.push(a[j] * (1 - s) * (1 - r) + b[j] * s * (1 - r) + c[j] * s * r + d[j] * (1 - s) * r); return o; };
    }
    var sconn = [], sblocks = [], S = lin(h), T = lin(q), w = h + 1, sl = w * w;
    for (k = 0; k < 3; k++) {
      var fn = part(k), p0 = fn(0, 0), ps = fn(1, 0), pr = fn(0, 1), nodes = new Int32Array(sl * (q + 1)), e0 = sconn.length / 8, a, t, j;
      var flip = (ps[2] - p0[2]) * (pr[0] - p0[0]) - (ps[0] - p0[0]) * (pr[2] - p0[2]) < 0;   // s, r and the axis must turn the right way
      for (t = 0; t <= q; t++) for (j = 0; j <= h; j++) for (i = 0; i <= h; i++) { var pp = flip ? fn(S[j], S[i]) : fn(S[i], S[j]); nodes[t * sl + j * w + i] = M.node([pp[0], -D / 2 + D * T[t] + O[1], pp[2]]); }
      for (t = 0; t < q; t++) for (j = 0; j < h; j++) for (i = 0; i < h; i++) { a = t * sl + j * w + i; sconn.push(nodes[a], nodes[a + 1], nodes[a + w + 1], nodes[a + w], nodes[a + sl], nodes[a + sl + 1], nodes[a + sl + w + 1], nodes[a + sl + w]); }
      sblocks.push({ name: 'Hub', dim: [h, h, q], e0: e0, ne: h * h * q, nodes: nodes });
    }
    /* how far a point lies out along blade k, measured from the axis */
    function along(k) { var f = ang(k), c = Math.cos(f), sn = Math.sin(f); return function (x, z) { return (x - O[0]) * sn + (z - O[2]) * c; }; }
    return { n: n, q: q, Rh: Rh, D: D, Lt: Lt, o: O, tipR: Rh + Lt + B.L * sL, winds: winds, fits: fits, sconn: sconn, sblocks: sblocks, rads: [along(0), along(1), along(2)] };
  }
  /* The rims of the three fittings, each node once: the nodes a seam ties to the cells of the hub. The rim on one face of the hub is
     left out (side -1: the face toward -y, +1: toward +y), the face that is held or joined as a whole. */
  function rotorRim(M, R, side) {
    var set = new Set(), y = R.o[1] + side * R.D / 2;
    R.fits.forEach(function (fb) { for (var u = 0; u <= 2 * R.n; u++) if (side * (y - M.P[3 * fb.nodes[u] + 1]) > 1e-9) set.add(fb.nodes[u]); });
    return Array.from(set);
  }
  add('rotor', 'Turbine rotor', 'shell', 'Three NACA 4418 blades on a solid steel hub, held at the back of the hub', function (level) {
    var B = BLADE, M = new Mesh('shell'), R = rotorMesh(M, level, { sL: 1, sc: 1, o: [0, 0, 0] }), Rh = R.Rh, D = R.D, rads = R.rads, k;
    var mats = [Object.assign({ name: 'Skin', t: 0.012 }, GLASS), Object.assign({ name: 'Web', t: 0.012 }, GLASS), Object.assign({ name: 'Root fitting', t: 0.04 }, STEEL)];
    var model = M.done(mats);
    model.solids = { conn: Int32Array.from(R.sconn), mat: [{ name: 'Hub', E: STEEL.E, nu: STEEL.nu, rho: STEEL.rho }] };
    /* the back face is the part that is held: a link from a held rim node would hold the next layer of cells with it, so the rim is tied everywhere else */
    var seams = F.seam(model, rotorRim(M, R, -1));
    function onBack(x, y, z) { return near(y, -D / 2) && Math.max(rads[0](x, z), rads[1](x, z), rads[2](x, z)) < Rh + 1e-6; }
    var back = edge(model, 'Hub back', onBack, { sup: [S_FIX, S_PIN] }); back.nodes = nodesWhere(model, onBack);   // the whole back face is held, drawn by its outline
    var regions = [back], tips = [];
    for (k = 0; k < 3; k++) (function (k) {
      function isTip(x, y, z) { return near(rads[k](x, z), R.tipR); }
      regions.push(edge(model, 'Tip ' + (k + 1), isTip, { loads: ['f'] }));
      tips = tips.concat(nodesWhere(model, isTip));
    })(k);
    for (k = 0; k < 3; k++) regions.push(surface(model, 'Blade ' + (k + 1), [R.winds[k]], -1, { loads: ['p'] }));
    var push = [0, 1, 2].map(function (j) { return { r: 'Tip ' + (j + 1), k: 'f', v: 2e3, d: [0, 1, 0] }; }), wind = [0, 1, 2].map(function (j) { return { r: 'Blade ' + (j + 1), k: 'p', v: 0 }; });
    return { model: model, blocks: M.blocks, solidBlocks: R.sblocks, seams: seams, regions: regions, hold: [], mats: mats, heat: [0.4, 1000, 12e-6],
      def: { sup: { 'Hub back': 'fix' }, loads: push.concat(wind), g: 0 },
      text: 'Three of the blades from the Turbine blade example, 120 degrees apart, on a solid steel hub, a three-sided block meshed in solid cells. Each blade sits on a short root fitting of 40 mm steel plate that widens to one side of the hub and is tied to the cells under its rim. The whole back of the hub is held. The rotor turns about y and the wind blows along y; the faces named Blade 1 to 3 are the sides the wind meets. It is a simple rotor, not a real one: a real hub is a rounded casting and a real blade ends in a round root. The check is beam theory for one blade on a root that does not give; fitting and hub do give a little, so the tips move slightly more.',
      checks: function (cfg, res) {
        var out = [], fs = [0, 1, 2].map(function (j) { return load(cfg, 'Tip ' + (j + 1), 'f'); });
        if ((cfg.sup['Hub back'] || 'free') !== 'fix' || cfg.g || placed(cfg) || fs.some(function (f) { return !f; })) return out;
        var live = cfg.loads.filter(function (l) { return l.v !== 0; });
        if (live.length !== 3 || !fs.every(function (f) { return live.indexOf(f) >= 0 && f.v === fs[0].v && f.d[0] === 0 && f.d[1] === 1 && f.d[2] === 0; })) return out;
        var mv = 0; tips.forEach(function (i) { mv += res.U[i * 6 + 1]; });
        out.push({ label: 'Movement of the blade tips', fe: mv / tips.length, ref: bladeBeam(fs[0].v, cfg.mats[0], cfg.mats[1]), unit: 'mm' });
        return out;
      } };
  });

  /* 8. Wind turbine: the rotor grown to blades of 117 m, on a shaft at the top of a steel tower, with the nacelle as a mass.
     Each part has its own kind of element: plates for the blades, solid cells for the hub, a beam for the shaft, and beams or solid
     cells for the tower, as chosen. The tower stands on the z axis, the hub sits upwind of it, and the wind blows along y. */
  var TURBINE = { sL: 5.85, sc: 2.4, H: 129.582, rise: 5.418, D0: 10, D1: 6.5, t0: 0.06, t1: 0.03, over: 11.35, mass: 630.888e3, wall: 0.026, fit: 0.08, shaft: [3, 0.1], push: 2e3, hub: { Rh: 1.92, D: 5.5, Lt: 2.05 }, hubMass: 190e3 };   // scales of the blade's span and section; the tower's height, the hub's height over its top, the tower's width and wall at the foot and at the top; from the tower's axis to the middle of the hub; the nacelle without its hub (kg); walls of the blades and of the root fittings; the shaft's width and wall; the push on each tip (N); the hub (m): from its axis to a side, its length along the axis, the length of a root fitting; the hub with its three root fittings (kg)
  function towerAt(z) { var T = TURBINE, a = z / T.H; return { D: T.D0 + (T.D1 - T.D0) * a, t: T.t0 + (T.t1 - T.t0) * a }; }
  /* the tube of the tower at height z, for a wall k times the one drawn: the wall keeps its middle line */
  function towerSec(z, k) { var w = towerAt(z); return B3.tube(w.D - w.t + w.t * k, w.t * k); }
  /* Beam theory for the tower, a tube whose width and wall change evenly from foot to top, built in at the foot:
     how far the top moves under a force P across it at the height of the hub, T.rise above the top, by bending and by shear. */
  function towerTop(P, m, k) {
    var T = TURBINE, N = 400, G = m.E / (2 * (1 + m.nu)), sum = 0, i;
    for (i = 0; i < N; i++) { var z = T.H * (i + 0.5) / N, sc = towerSec(z, k), arm = T.H - z; sum += (arm * (arm + T.rise) / (m.E * sc.Iy) + 1 / (G * sc.Asz)) * T.H / N; }
    return P * sum;
  }
  /* The floater of the 3D floater screen as parts of a shell model: its nodes are added to the model, its members become beams with
     their own tubes and boxes, and where a member starts at the wall of a column, a stiff link carries it from the column's axis.
     Each column stands on a water spring half way up the pontoons, and the three outer columns are held sideways at the fairlead level
     by springs that stand for the mooring. Gives the nodes by their keys, the members as runs of nodes, and the points to add. */
  var AFLOAT = { moor: 25e3, rhoW: 1025, wall: 0.05, draft: [7.5, 34.5] };   // sideways hold at each fairlead (N/m in x and in y), density of the sea (kg/m3), the wall (m), the range of the draft (m)
  /* The draft of a floater, keel to waterline (m): the one set in Parameters, or the drawn 20 m. It is kept between the deck of the
     pontoons and the deck of the columns, so that the waterline cuts the columns alone and their water springs stay what they are. */
  function draftOf(cfg) { var d = cfg ? +cfg.draft : NaN; return isFinite(d) && d >= AFLOAT.draft[0] && d <= AFLOAT.draft[1] ? d : 20; }
  /* the ballast that lets the floater float at its draft, spread on the pontoons as before */
  function setDraft(cfg, bpts, ballastAt, hull) { if (!hull) return; var b = ballastAt(draftOf(cfg)), ks = Object.keys(hull.share); bpts.forEach(function (p, i) { p.m = b * hull.share[ks[i]]; }); }
  /* the push of the still water at the draft d, for a run with the own weight: under each column what that column pushes away, the
     rest along the pontoons */
  function liftAt(Fv, hull, d) {
    var GEO = B3.GEO, gw = AFLOAT.rhoW * 9.81, cols = 0;
    [0, 1, 2, 3].forEach(function (c) { var r = c ? GEO.ro : GEO.rc, v = PI * r * r * d; cols += v; Fv[hull.at['c' + c + ':0'] * 6 + 2] += gw * v; });
    Object.keys(hull.share).forEach(function (q) { Fv[+q * 6 + 2] += gw * (B3.hullVolume(d) - cols) * hull.share[q]; });
  }
  /* The walls of the floater as plates, on the frame `fl` of the 3D floater screen: each column a tube of shell elements with a deck at
     its top and a plate at its keel, each pontoon a box from column to column. The wall has a ring of nodes at every node of the frame,
     where a bulkhead holds it in shape; floaterParts ties each ring to its node. Returns { rings: by the key of the frame's node, or
     'p' + pontoon + ':' + station for a pontoon, blocks: by the name of the member }. */
  function floaterSkin(M, fl, level, mat) {
    /* Round a column the count divides by twelve: a pontoon is as wide as an outer column, so its sides touch that column a quarter turn
       off its own direction, and the three pontoons split the centre column in thirds; with twelve to a turn all of these lines are lines
       of nodes. Up a column there is a row of nodes at the deck of the pontoons, and the rows below it are the rows of a pontoon's side. */
    var GEO = B3.GEO, t = AFLOAT.wall, nc = [24, 24, 48][level], step = [7.5, 3.75, 2.5][level], low = [3.5, 1.75, 1.25][level], al = 2 * PI / nc, fat = Math.pow(Math.sin(al) / al * (2 + Math.cos(al)) / 3, -0.25);
    var rings = {}, blocks = {}, cz = GEO.colz, nq = nc / 4, i, j, c, k, zd = GEO.zp + GEO.ph / 2, zb = GEO.zs - GEO.ds / 2, lev = cz.slice();
    [zd, zb].forEach(function (z) { if (lev.indexOf(z) < 0) lev.push(z); }); lev.sort(function (a, b) { return a - b; });   // and a row at the lower edge of the struts, where they meet the columns
    var zs = [lev[0]], row = [0];   // the rows of every column, and the row of each level of the frame
    for (j = 1; j < lev.length; j++) {
      var nr = Math.max(1, Math.round((lev[j] - lev[j - 1]) / (lev[j] <= zd ? low : step)));
      for (i = 1; i <= nr; i++) zs.push(i === nr ? lev[j] : lev[j - 1] + (lev[j] - lev[j - 1]) * i / nr);
      if (cz.indexOf(lev[j]) >= 0) row.push(zs.length - 1);
    }
    var zLow = zs.filter(function (z) { return z <= zd; }), walls = [];   // from the keel to the deck of the pontoons
    for (c = 0; c < 4; c++) (function (c) {
      var e = c ? B3.arm(c - 1) : [0, 0, 0], cx = c ? GEO.R * e[0] : 0, cy = c ? GEO.R * e[1] : 0, rm = ((c ? GEO.ro : GEO.rc) - t / 2) * fat, name = c ? 'Outer column ' + c : 'Centre column';
      var H = cz[cz.length - 1] - cz[0], R = zs.map(function (z) { return (z - cz[0]) / H; });
      var wall = M.sheet(name, lin(nc), R, function (s, r) { var a = al * (Math.round(s * nc) % nc), z = zs[Math.round(r * H * 1e6) / 1e6 === 0 ? 0 : nearestIx(zs, cz[0] + r * H)]; return [cx + rm * Math.cos(a), cy + rm * Math.sin(a), z]; }, mat, { wrap: true });
      blocks[name] = [wall]; walls[c] = wall;
      for (j = 0; j < cz.length; j++) { var ring = []; for (i = 0; i < nc; i++) ring.push(wall.nodes[row[j] * (nc + 1) + i]); rings['c' + c + ':' + j] = ring; }
      /* the two ends: a square of elements in the middle, and four strips from its sides out to the wall */
      [cz[0], cz[cz.length - 1]].forEach(function (z) {
        var a = 0.45 * rm, Q = lin(nq);
        blocks[name].push(M.sheet(name, Q, Q, function (s, r) { return [cx + a * (2 * s - 1), cy + a * (2 * r - 1), z]; }, mat));
        for (var q = 0; q < 4; q++) (function (q) {
          var a0 = -PI / 4 + q * PI / 2, c0 = [a * Math.SQRT2 * Math.cos(a0), a * Math.SQRT2 * Math.sin(a0)], c1 = [a * Math.SQRT2 * Math.cos(a0 + PI / 2), a * Math.SQRT2 * Math.sin(a0 + PI / 2)];
          blocks[name].push(M.sheet(name, Q, [0, 1], function (s, r) {
            var ix = (Math.round(s * nq) + q * nq - nc / 8 + nc) % nc, an = al * ix, ex = c0[0] + (c1[0] - c0[0]) * s, ey = c0[1] + (c1[1] - c0[1]) * s;
            return [cx + ex + r * (rm * Math.cos(an) - ex), cy + ey + r * (rm * Math.sin(an) - ey), z];
          }, mat));
        })(q);
      });
    })(c);
    /* where a strut meets a column: the nodes of the wall elements that its end covers, from its lower edge up to the deck, on both rows */
    var rTop = row[cz.length - 1], rLow = zs.indexOf(zb);
    for (k = 0; k < 3; k++) [0, 1].forEach(function (s) {
      var e = B3.arm(k), c = s ? k + 1 : 0, th = Math.atan2(e[1], e[0]) + (s ? PI : 0), rr = ((c ? GEO.ro : GEO.rc) - t / 2) * fat, reach = GEO.ds / 2 + rr * al - 1e-9, set = [];
      [rLow, rTop].forEach(function (rw) {
        for (i = 0; i < nc; i++) { var d = (((al * i - th) % (2 * PI)) + 3 * PI) % (2 * PI) - PI; if (Math.abs(d) * rr < reach) set.push(walls[c].nodes[rw * (nc + 1) + i]); }
      });
      rings['w' + k + ':' + s] = set;
    });
    /* a pontoon: its keel and its deck lie on rows of the columns, the keel level with theirs, and its sides have the columns' rows between */
    var nb = [4, 6, 8][level], nh = zLow.length - 1, np = 2 * (nb + nh), nP = [3, 5, 8][level], sub = 2, bm = GEO.pb - t;
    function around(ix) {   // the point number ix round the box's wall, anticlockwise seen against the pontoon's own direction: how far to the side, and how high
      ix %= np;
      if (ix <= nb) return [-bm / 2 + bm * ix / nb, zLow[0]];
      if (ix <= nb + nh) return [bm / 2, zLow[ix - nb]];
      if (ix <= 2 * nb + nh) return [bm / 2 - bm * (ix - nb - nh) / nb, zLow[nh]];
      return [-bm / 2, zLow[nh - (ix - 2 * nb - nh)]];
    }
    /* Round the centre column the three pontoons are one piece with it and with each other. Their sides run on until they meet, in three
       corners between the pontoons; their decks and their keels run on to the wall of the column and end on its own nodes, a third of the
       way round each. So a pontoon starts as a mouth a little way out, and from there to the column it is a deck, a keel and two sides. */
    var n2 = nc / 2, ns = (n2 - nb) / 2, dmo = GEO.R - 8;   // the far end: half an outer column, the sides of a pontoon, and its mouth there
    var ks = (nc / 3 - nb) / 2, nrad = [1, 1, 2][level], n3 = nc / 3, rcn = bm / 2 / Math.sin(PI / 3), dC = rcn / 2, dm = 6.5, iD = zs.indexOf(zd), corner = {}, P = M.P;
    function cornerAt(deg) { deg = ((Math.round(deg) % 360) + 360) % 360; return corner[deg] || (corner[deg] = [rcn * Math.cos(deg * PI / 180), rcn * Math.sin(deg * PI / 180)]); }
    for (k = 0; k < 3; k++) (function (k) {
      var e = B3.arm(k), r1 = GEO.rc, r2 = GEO.R - GEO.ro, name = 'Pontoon ' + (k + 1), na = nP * sub, th = GEO.ang[k];
      var D = [dm]; for (j = 1; j <= nP; j++) { var d0 = D[D.length - 1], d1 = j === nP ? dmo : r1 + (r2 - r1) * j / nP; for (i = 1; i <= sub; i++) D.push(i === sub ? d1 : d0 + (d1 - d0) * i / sub); }
      var box = M.sheet(name, lin(np), lin(na), function (s, r) { var q = around(Math.round(s * np)), d = D[Math.round(r * na)]; return [d * e[0] - q[0] * e[1], d * e[1] + q[0] * e[0], q[1]]; }, mat, { wrap: true });
      blocks[name] = [box];
      for (j = 0; j <= nP; j++) { var ring = []; for (i = 0; i < np; i++) ring.push(box.nodes[j * sub * (np + 1) + i]); rings['p' + k + ':' + j] = ring; }
      /* the edge of this pontoon's third: a corner, along one side to the mouth, across the mouth, and back along the other side to the next corner */
      var c0 = cornerAt(th - 60), c1 = cornerAt(th + 60), i0 = Math.round(((th - 60 + 360) % 360) / 360 * nc);
      function edge(ix) {
        if (ix === 0) return c0; if (ix === n3) return c1;
        var q = ix <= ks ? -bm / 2 : ix >= ks + nb ? bm / 2 : -bm / 2 + bm * (ix - ks) / nb, d = ix < ks ? dC + (dm - dC) * ix / ks : ix > ks + nb ? dC + (dm - dC) * (n3 - ix) / ks : dm;
        return [d * e[0] - q * e[1], d * e[1] + q * e[0]];
      }
      [0, iD].forEach(function (rw) {   // the keel, level with the keel of the column, and the deck
        blocks[name].push(M.sheet(name, lin(n3), lin(nrad), function (s, r) {
          var ix = rw ? n3 - Math.round(s * n3) : Math.round(s * n3), rr = Math.round(r * nrad), n = walls[0].nodes[rw * (nc + 1) + (i0 + ix) % nc], u = edge(ix);   // the deck the other way round, so that both face outward
          if (rr === 0) return [P[3 * n], P[3 * n + 1], P[3 * n + 2]];
          return rr === nrad ? [u[0], u[1], zs[rw]] : [P[3 * n] + (u[0] - P[3 * n]) * rr / nrad, P[3 * n + 1] + (u[1] - P[3 * n + 1]) * rr / nrad, zs[rw]];
        }, mat));
      });
      [0, 1].forEach(function (far) {   // the two sides, from a corner to the mouth
        blocks[name].push(M.sheet(name, lin(ks), lin(nh), function (s, r) { var ix = Math.round(s * ks), u = edge(far ? n3 - ks + ix : ix); return [u[0], u[1], zLow[Math.round(r * nh)]]; }, mat));   // each from its end that makes it face outward
      });
      /* a bulkhead from the column to the corner this pontoon shares with the one before it. A side ends at its corner, short of the
         column; without this plate what a side carries up and down could reach the column only by bending the deck and the keel. */
      blocks[name].push(M.sheet(name, lin(nrad), lin(nh), function (s, r) {
        var rr = Math.round(s * nrad), jz = Math.round(r * nh), n = walls[0].nodes[jz * (nc + 1) + i0 % nc];
        if (rr === 0) return [P[3 * n], P[3 * n + 1], P[3 * n + 2]];
        return rr === nrad ? [c0[0], c0[1], zLow[jz]] : [P[3 * n] + (c0[0] - P[3 * n]) * rr / nrad, P[3 * n + 1] + (c0[1] - P[3 * n + 1]) * rr / nrad, zLow[jz]];
      }, mat));
      /* The far end is one piece with the outer column. A pontoon is as wide as that column, so its sides run on straight into the wall of
         the column and end on the two lines of nodes where they touch it, and its deck and its keel end on the half of the wall between
         those lines. Between a side and the round wall the plate runs out to a point; there it is one four-cornered element with a
         sharp corner, and two rows of elements from there on. */
      var wo = walls[k + 1], iT = Math.round((((th + 270) % 360) + 360) % 360 / 360 * nc) % nc;
      function colN(rw, ix) { return wo.nodes[rw * (nc + 1) + ((iT - ix) % nc + nc) % nc]; }
      function sideXY(a, far) {   // along a side from the column (a = 0) to the mouth (a = ns)
        var n = colN(0, far ? n2 : 0), q = far ? bm / 2 : -bm / 2, mx = dmo * e[0] - q * e[1], my = dmo * e[1] + q * e[0];
        if (a === 0) return [P[3 * n], P[3 * n + 1]]; if (a === ns) return [mx, my];
        /* the first step from the column is as long as the step round the column beside it, and the steps grow from there to the mouth */
        var Ls = Math.hypot(mx - P[3 * n], my - P[3 * n + 1]), ro1 = Math.hypot(P[3 * n] - GEO.R * e[0], P[3 * n + 1] - GEO.R * e[1]), f = Math.pow(a / ns, Math.log(ro1 * Math.sin(al) / Ls) / Math.log(1 / ns));
        return [P[3 * n] + (mx - P[3 * n]) * f, P[3 * n + 1] + (my - P[3 * n + 1]) * f];
      }
      function outXY(ix) {   // the edge away from the column: up one side, across the mouth, down the other
        if (ix <= ns) return sideXY(ix, 0); if (ix >= ns + nb) return sideXY(n2 - ix, 1);
        var q = -bm / 2 + bm * (ix - ns) / nb; return [dmo * e[0] - q * e[1], dmo * e[1] + q * e[0]];
      }
      [0, iD].forEach(function (rw) {
        var z = zs[rw], flip = !rw, w = n2 - 2;   // the keel the other way round, so that both face outward
        function A(ix) { var n = colN(rw, ix); return [P[3 * n], P[3 * n + 1], P[3 * n + 2]]; }
        function O(ix) { var u = outXY(ix); return [u[0], u[1], z]; }
        function Md(ix) {   // half way; next to a point a little beyond that, so that the element at the point has four real corners
          var a = A(ix), o = O(ix), m = [(a[0] + o[0]) / 2, (a[1] + o[1]) / 2, z];
          if (ix === 1 || ix === n2 - 1) { var t0 = A(ix === 1 ? 0 : n2), g = 0.32 * Math.hypot(a[0] - o[0], a[1] - o[1]), L = Math.hypot(m[0] - t0[0], m[1] - t0[1]); m[0] += g * (m[0] - t0[0]) / L; m[1] += g * (m[1] - t0[1]) / L; }
          return m;
        }
        blocks[name].push(M.sheet(name, lin(w), lin(2), function (s, r) { var ix = 1 + (flip ? w - Math.round(s * w) : Math.round(s * w)), rr = Math.round(r * 2); return rr === 0 ? A(ix) : rr === 1 ? Md(ix) : O(ix); }, mat));
        [[A(0), A(1), Md(1), O(1)], [A(n2 - 1), A(n2), O(n2 - 1), Md(n2 - 1)]].forEach(function (c4) {
          if (flip) c4 = [c4[1], c4[0], c4[3], c4[2]];
          /* sharp: the stress read at and next to the sharp corner of this element grows as the mesh gets finer, and Details says so where the largest stress sits on one of its nodes */
          var kite = M.sheet(name, [0, 1], [0, 1], function (s, r) { return c4[r ? 3 - s : s]; }, mat); kite.sharp = true;
          blocks[name].push(kite);
        });
      });
      [0, 1].forEach(function (far) {
        blocks[name].push(M.sheet(name, lin(ns), lin(nh), function (s, r) { var a = Math.round(s * ns), u = sideXY(far ? a : ns - a, far); return [u[0], u[1], zLow[Math.round(r * nh)]]; }, mat));
      });
    })(k);
    return { rings: rings, blocks: blocks, joined: true };   // joined: the pontoons are one piece with the columns at both ends
  }
  /* The walls of the floater as solid cells laid on the joined plates of floaterSkin: every plate grown into one cell through the
     50 mm wall, half the wall to each side of its middle surface. Where a plate bends round a corner of its own, as a pontoon round
     the corners of its box, the cells meet on the mitre. Where two plates carry on into each other in one surface, their cells share
     their nodes. Where plates meet at an angle, as a deck on the wall of a column, the cells of each end on their own nodes, and those
     nodes are tied together with stiff links to a point on the middle line, as a weld holds them: `ties` gives these, made into
     joints by floaterParts. The rings are the nodes of the cells at the rings of the plates, so the frame holds them as before. */
  function floaterBricks(M, fl, level, sconn, sblocks) {
    var S = new Mesh('shell'), sk = floaterSkin(S, fl, level, 0), t = AFLOAT.wall, P = S.P, e0 = sconn.length / 8;
    function pt(n) { return [P[3 * n], P[3 * n + 1], P[3 * n + 2]]; }
    function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
    function crs(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
    function unit(a) { var l = Math.hypot(a[0], a[1], a[2]); return [a[0] / l, a[1] / l, a[2] / l]; }
    function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
    /* the normals of the elements round each node, block by block */
    var around = S.blocks.map(function () { return new Map(); });
    S.blocks.forEach(function (b, bi) {
      var ni = b.dim[0], w = ni + 1;
      for (var e = 0; e < b.ne; e++) {
        var i = e % ni, j = (e / ni) | 0, q = [j * w + i, j * w + i + 1, (j + 1) * w + i + 1, (j + 1) * w + i].map(function (k) { return b.nodes[k]; });
        var n = unit(crs(sub(pt(q[2]), pt(q[0])), sub(pt(q[3]), pt(q[1]))));
        q.forEach(function (g) { var l = around[bi].get(g); if (!l) around[bi].set(g, l = []); if (!l.some(function (m) { return dot(m, n) > 1 - 1e-9; })) l.push(n); });
      }
    });
    /* how far the faces of the wall lie from its middle surface at a node of a block: half the wall along the normal, or along the
       mitre where the block bends at the node (two directions of its elements there; more is not met on this hull) */
    function offset(list) {
      var a = list[0], b = null, i;
      for (i = 1; i < list.length; i++) if (dot(list[i], a) < 1 - 1e-6) { b = list[i]; break; }
      if (!b) { var m = [0, 0, 0]; list.forEach(function (n) { m[0] += n[0]; m[1] += n[1]; m[2] += n[2]; }); m = unit(m); return [m[0] * t / 2, m[1] * t / 2, m[2] * t / 2]; }
      var c = t / 2 / (1 + dot(a, b)); return [(a[0] + b[0]) * c, (a[1] + b[1]) * c, (a[2] + b[2]) * c];
    }
    /* the offsets met at each node of the middle surface, one for all the blocks whose faces fall together there */
    var at = new Map(), cell = S.blocks.map(function () { return new Map(); });
    S.blocks.forEach(function (b, bi) {
      around[bi].forEach(function (list, g) {
        var o = offset(list), here = at.get(g); if (!here) at.set(g, here = []);
        var hit = null;
        for (var i = 0; i < here.length && !hit; i++) { var h = here[i].o, dp = Math.hypot(h[0] - o[0], h[1] - o[1], h[2] - o[2]), dm = Math.hypot(h[0] + o[0], h[1] + o[1], h[2] + o[2]); if (dp < 0.02 * t) hit = [here[i], 1]; else if (dm < 0.02 * t) hit = [here[i], -1]; }
        if (!hit) { here.push({ o: o }); hit = [here[here.length - 1], 1]; }
        cell[bi].set(g, hit);
      });
    });
    function face(bi, g, side) {   // the node of the cells of block bi at node g of the middle surface, on the side of its normal (1) or the other (-1)
      var h = cell[bi].get(g), o = h[0].o, s = side * h[1], x = pt(g);
      return M.node([x[0] + s * o[0], x[1] + s * o[1], x[2] + s * o[2]]);
    }
    S.blocks.forEach(function (b, bi) {
      var ni = b.dim[0], nj = b.dim[1], w = ni + 1, sl = w * (nj + 1), nodes = new Int32Array(sl * 2), k, j, i;
      for (k = 0; k < 2; k++) for (j = 0; j <= nj; j++) for (i = 0; i <= ni; i++) nodes[k * sl + j * w + i] = face(bi, b.nodes[j * w + i], k ? 1 : -1);
      var c0 = sconn.length / 8;
      for (j = 0; j < nj; j++) for (i = 0; i < ni; i++) { var a = j * w + i; sconn.push(nodes[a], nodes[a + 1], nodes[a + w + 1], nodes[a + w], nodes[sl + a], nodes[sl + a + 1], nodes[sl + a + w + 1], nodes[sl + a + w]); }
      sblocks.push({ name: b.name, dim: [ni, nj, 1], e0: c0, ne: ni * nj, nodes: nodes, sharp: !!b.sharp });
    });
    /* where the cells of plates that meet at an angle end on nodes of their own, a weld ties them: all of them to a point of the middle line */
    var ties = [];
    at.forEach(function (here, g) {
      if (here.length < 2) return;
      var x = pt(g), set = [];
      here.forEach(function (h) { [1, -1].forEach(function (s) { var q = M.node([x[0] + s * h.o[0], x[1] + s * h.o[1], x[2] + s * h.o[2]]); if (set.indexOf(q) < 0) set.push(q); }); });
      ties.push({ at: x, nodes: set });
    });
    /* the rings: every node of the cells at the nodes of a ring of the plates */
    var rings = {};
    Object.keys(sk.rings).forEach(function (key) {
      var set = [];
      sk.rings[key].forEach(function (g) { (at.get(g) || []).forEach(function (h) { var x = pt(g); [1, -1].forEach(function (s) { var q = M.node([x[0] + s * h.o[0], x[1] + s * h.o[1], x[2] + s * h.o[2]]); if (set.indexOf(q) < 0) set.push(q); }); }); });
      rings[key] = set;
    });
    return { rings: rings, blocks: null, e0: e0, ne: sconn.length / 8 - e0, ties: ties, joined: true };
  }
  function nearestIx(list, v) { var b = 0; for (var i = 1; i < list.length; i++) if (Math.abs(list[i] - v) < Math.abs(list[b] - v)) b = i; return b; }
  /* The floater as parts beside the mesh. With a `skin` (floaterSkin) the columns and the pontoons are the plates of that skin, and each
     node of the frame holds the ring of the wall around it; without one they are beams. The struts are beams either way. */
  function floaterParts(model, level, kLink, fl, skin, keep) {
    var ids = fl.nodes.map(function (q) { return F.addNode(model, [q.x, q.y, q.z]); }), at = {}, runs = {}, share = {}, lenP = 0;
    fl.nodes.forEach(function (q, i) { at[q.key] = ids[i]; });
    if (!model.lines) model.lines = [];
    /* An end set off from its node of the frame. A strut ends on the wall of its column, just under the deck: in a hull of plates or cells
       that end is tied to the nodes of the wall it covers (`weld`), as a tube welded on is; in a hull of beams a stiff arm reaches it from
       the column's middle (`weld` null). Neither is drawn: the arm's stick would show through the deck. A pontoon's arm is drawn. */
    var welds = [], follow = [];
    function end(n, off, weld) {
      if (!off || !(off[0] || off[1] || off[2])) return ids[n];
      var q = fl.nodes[n], m = F.addNode(model, [q.x + off[0], q.y + off[1], q.z + off[2]]);
      if (weld) { var jt = F.joint(model, m, weld, { k: kLink }); jt.lines.forEach(function (i) { model.lines[i].inside = true; }); welds.push(jt); return m; }
      var ln = { kind: 'link', a: ids[n], b: m, k: kLink }; if (weld === null) ln.inside = true;
      model.lines.push(ln); return m;
    }
    var first = {}, last = {};
    fl.elems.forEach(function (e) { if (!first[e.member]) first[e.member] = e; last[e.member] = e; });
    fl.elems.forEach(function (e) {
      var sc = fl.secs[e.sec], E = sc.E || fl.E, G = sc.G || fl.G, mem = fl.members[e.member], st = mem.type === 'strut', a = end(e.a, e.ra, st ? (skin ? skin.rings['w' + mem.idx + ':0'] : null) : undefined), b = end(e.b, e.rb, st ? (skin ? skin.rings['w' + mem.idx + ':1'] : null) : undefined), run = runs[mem.name] || (runs[mem.name] = []);
      if (!skin || mem.type === 'strut') {
        var ln = { kind: 'beam', a: a, b: b, sec: sc, E: E, nu: E / (2 * G) - 1, rho: sc.rho || fl.rho, up: e.vref };
        /* the picture: a pontoon runs on to the middle of the column at each end, and the three meet in a point at the centre; a strut runs a little way into its columns */
        if (mem.type === 'pon') { if (e === first[mem.id]) ln.draw = { a: Math.hypot(e.ra[0], e.ra[1]), va: 1 / Math.sqrt(3) }; if (e === last[mem.id]) ln.draw = Object.assign(ln.draw || {}, { b: Math.hypot(e.rb[0], e.rb[1]) }); }
        else if (mem.type === 'strut') ln.draw = { a: e === first[mem.id] ? 0.5 : 0, b: e === last[mem.id] ? 0.5 : 0 };
        model.lines.push(ln);
      }
      if (!run.length) run.push(a); run.push(b);
      if (mem.type === 'pon') { var X = model.X, l = Math.hypot(X[3 * a] - X[3 * b], X[3 * a + 1] - X[3 * b + 1], X[3 * a + 2] - X[3 * b + 2]); lenP += l; share[a] = (share[a] || 0) + l / 2; share[b] = (share[b] || 0) + l / 2; }
    });
    Object.keys(share).forEach(function (n) { share[n] /= lenP; });
    var joints = [];
    if (skin) {
      /* At the deck of a column only the struts hang on its ring, and they now meet the wall itself, so the deck is not held round by a
         bulkhead there: the deck's own plates hold it. The node of the frame there is left out of the hull and held still, and what a
         load or a support puts on it goes to its ring (`follow`). Where more hangs on it (`keep`: the tower on the centre column), it
         stays a stiff bulkhead, as at the other levels. */
      var topKey = ':' + (B3.GEO.colz.length - 1);
      fl.nodes.forEach(function (q) {
        if (!skin.rings[q.key] || q.key.charAt(0) !== 'c') return;
        if (q.key.slice(-topKey.length) === topKey && (keep || []).indexOf(q.key) < 0) follow.push({ n: at[q.key], to: skin.rings[q.key].slice() });
        else joints.push(F.joint(model, at[q.key], skin.rings[q.key], { k: kLink }));
      });
      /* where the wall of a pontoon is one piece with its columns, its first node and its last hold no ring: the plates carry the joints themselves */
      [0, 1, 2].forEach(function (k) { runs['Pontoon ' + (k + 1)].forEach(function (n, j, run) { if (!skin.joined || (j && j < run.length - 1)) joints.push(F.joint(model, n, skin.rings['p' + k + ':' + j], { k: kLink })); }); });
      var ties = (skin.ties || []).map(function (q) { return F.joint(model, F.addNode(model, q.at), q.nodes, { k: kLink }); });   // the welds of a hull of cells
      joints.concat(ties).forEach(function (jt) { jt.lines.forEach(function (q) { model.lines[q].inside = true; }); });   // bulkheads and welds, hidden by the wall
    }
    /* The springs sit on the middle of a column, inside its wall, so they are not drawn there (`inside`): the screen draws a sign for each
       instead, as on the 3D floater of beams. A water spring sits half way up the pontoons, where they join its column, on the ring of
       the bulkhead there, as on the 3D floater of beams; its height changes nothing in how the floater bobs or tilts, only where its
       force goes into the hull. A mooring spring is marked at the column's wall at the fairlead (`at`), pointing away from the centre of
       the floater (`out`). */
    var springs = [0, 1, 2, 3].map(function (c) { return { n: at['c' + c + ':1'], k: [0, 0, B3.waterSpring(c, AFLOAT.rhoW), 0, 0, 0], sign: 'water', inside: true }; });
    [1, 2, 3].forEach(function (c) {
      var n = at['c' + c + ':2'], X = model.X, x = X[3 * n], y = X[3 * n + 1], r = Math.hypot(x, y), u = [x / r, y / r, 0];
      springs.push({ n: n, k: [AFLOAT.moor, AFLOAT.moor, 0, 0, 0, 0], sign: 'moor', inside: true, at: [x + B3.GEO.ro * u[0], y + B3.GEO.ro * u[1], X[3 * n + 2]], out: u });
    });
    return { fl: fl, at: at, runs: runs, share: share, springs: springs, top: at['c0:6'], joints: joints, ties: ties || [], welds: welds, follow: follow, skin: skin || null };
  }
  /* The floater with every plate, stiffener and frame of its inside (inmodel3s.js), alone or under the wind turbine, and what its builder shares with this file */
  var FIN = typeof FLOATINEX !== 'undefined' ? FLOATINEX : require('./inmodel3s.js');
  function finShare() { return { F: F, B3: B3, surface: surface, S_FIX: S_FIX, AFLOAT: AFLOAT, draftOf: draftOf, load: load, onlyLoads: onlyLoads, placed: placed }; }
  /* Puts a finished shell model into an empty mesh, its materials moved on by `mo`: what is built after it lies behind it, so the model's own node and element numbers stay. */
  function begin(M, model, blocks, mo) {
    var i; for (i = 0; i < model.X.length; i++) M.P.push(model.X[i]);
    for (i = 0; i < model.conn.length; i++) M.conn.push(model.conn[i]);
    for (i = 0; i < model.emat.length; i++) M.emat.push(model.emat[i] + mo);
    blocks.forEach(function (b) { b.mat += mo; M.blocks.push(b); });
  }
  add('turbine', 'Wind turbine', 'shell', 'Three blades of 117 m on a solid hub, a nacelle, a steel tower of 129.6 m and a floater, each part in its own kind of element', function (level, opt) {
    var T = TURBINE, solid = opt.tower === 'solid', afloat = opt.floater !== 'none', z0 = afloat ? B3.GEO.zt : 0, G = { sL: T.sL, sc: T.sc, o: [0, -T.over, T.H + T.rise + z0], pf: IEA15, hub: T.hub }, M = new Mesh('shell'), k, i, j, t;
    /* the floater w/ internal first, as it is built for its own example: its plates take the materials after those of the turbine */
    var MO = 4, ins = opt.floater === 'inside' ? FIN.hull(level, finShare()) : null;
    if (ins) begin(M, ins.model, ins.blocks, MO);
    var e0R = M.conn.length / 4, R = rotorMesh(M, level, G), Rh = R.Rh, D = R.D, rads = R.rads, O = G.o;
    var mats = [Object.assign({ name: 'Skin', t: T.wall }, GLASS), Object.assign({ name: 'Web', t: T.wall }, GLASS), Object.assign({ name: 'Root fitting', t: T.fit }, STEEL)];
    mats.push(Object.assign({ name: 'Tower wall at the foot', t: T.t0 }, STEEL)); if (solid) mats[3].fixed = true;   // the cells are drawn with their wall, so it is not typed; the steel is the same entry both ways
    var sconn = R.sconn.slice(), sblocks = R.sblocks.slice(), nHub = sconn.length / 8, ringTop = [], ringFoot = [], footAll = [];
    if (solid) {
      /* one cell through the wall. The corners sit a little outside the round tube, so that the many-sided one bends, and weighs, as the round one does */
      var nc = [16, 24, 32][level], nz = [24, 40, 60][level], w = nc + 1, sl = 2 * w, nodes = new Int32Array(sl * (nz + 1)), al = 2 * PI / nc, fat = Math.pow(Math.sin(al) / al * (2 + Math.cos(al)) / 3, -0.25), a;
      for (t = 0; t <= nz; t++) for (j = 0; j < 2; j++) for (i = 0; i <= nc; i++) {
        var z = T.H * t / nz, wl = towerAt(z), rr = (wl.D / 2 - j * wl.t) * fat, n = M.node([rr * Math.cos(al * (i % nc)), rr * Math.sin(al * (i % nc)), z + z0]);
        nodes[t * sl + j * w + i] = n;
        if (i < nc && t === 0) { footAll.push(n); if (j === 0) ringFoot.push(n); }
        if (i < nc && t === nz) ringTop.push(n);
      }
      for (t = 0; t < nz; t++) for (i = 0; i < nc; i++) { a = t * sl + i; sconn.push(nodes[a], nodes[a + 1], nodes[a + w + 1], nodes[a + w], nodes[a + sl], nodes[a + sl + 1], nodes[a + sl + w + 1], nodes[a + sl + w]); }
      sblocks.push({ name: 'Tower', dim: [nc, 1, nz], e0: nHub, ne: nc * nz, nodes: nodes });
    }
    /* the floater's own frame, and its walls where it is plates: these go into the mesh before it is closed */
    var fl = afloat && !ins ? B3.floater({ nPon: [3, 5, 8][level], nStrut: [2, 4, 6][level] }) : null, plates = opt.floater === 'plates', cells = opt.floater === 'solid', skin = null, nTow = sconn.length / 8 - nHub;
    if (plates || cells) mats.push({ name: 'Floater wall', t: AFLOAT.wall, E: fl.E, nu: fl.E / (2 * fl.G) - 1, rho: fl.rho });
    if (plates) skin = floaterSkin(M, fl, level, 4);
    if (ins) mats = mats.concat(ins.mats);
    if (cells) { mats[4].fixed = true; skin = floaterBricks(M, fl, level, sconn, sblocks); }   // the cells are drawn with their wall, so it is not typed
    var model = M.done(mats), nS = sconn.length / 8, semat = new Uint8Array(nS); for (i = nHub; i < nS; i++) semat[i] = i < nHub + nTow ? 1 : 2;
    /* The hub is a block of steel as stiff as steel, but a real hub is a hollow casting: with its three root fittings, which stand for
       the pitch bearings, it weighs what the hub of the reference turbine weighs, 190 t (NREL/TP-5000-75698, Table 5-1) */
    var X = model.X, hubV = 0, towV = 0, fitM = 0;
    function corner(n) { return [X[3 * n], X[3 * n + 1], X[3 * n + 2]]; }
    function tet(a, b, c, d) { var u = sub3(b, a), v = sub3(c, a), w = sub3(d, a); return Math.abs(u[0] * (v[1] * w[2] - v[2] * w[1]) - u[1] * (v[0] * w[2] - v[2] * w[0]) + u[2] * (v[0] * w[1] - v[1] * w[0])) / 6; }
    function sub3(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
    function cross(u, v) { return Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]); }
    function cell(e) { var hc = []; for (var c = 0; c < 8; c++) hc.push(corner(sconn[8 * e + c])); return tet(hc[0], hc[1], hc[3], hc[4]) + tet(hc[1], hc[2], hc[3], hc[6]) + tet(hc[1], hc[4], hc[5], hc[6]) + tet(hc[3], hc[4], hc[6], hc[7]) + tet(hc[1], hc[3], hc[4], hc[6]); }
    for (i = 0; i < nHub; i++) hubV += cell(i);
    if (ins) for (i = nHub; i < nHub + nTow; i++) towV += cell(i);
    for (i = 0; i < model.conn.length / 4; i++) if (model.emat[i] === 2) {
      var q4 = [0, 1, 2, 3].map(function (j) { return corner(model.conn[4 * i + j]); }), a1 = sub3(q4[1], q4[0]), a3 = sub3(q4[3], q4[0]), b1 = sub3(q4[3], q4[2]), b3 = sub3(q4[1], q4[2]);
      fitM += (cross(a1, a3) + cross(b1, b3)) / 2 * T.fit * STEEL.rho;
    }
    var hubRho = Math.max(0, T.hubMass - fitM) / hubV;
    model.solids = { conn: Int32Array.from(sconn), emat: semat, mat: [{ name: 'Hub', E: STEEL.E, nu: STEEL.nu, rho: hubRho }, { name: 'Tower', E: STEEL.E, nu: STEEL.nu, rho: STEEL.rho }] };
    if (cells) model.solids.mat.push({ name: 'Floater', E: fl.E, nu: fl.E / (2 * fl.G) - 1, rho: fl.rho });
    /* the face of the hub toward the tower is joined to the shaft as a whole, so the rims of the fittings are tied everywhere else */
    /* The links of this model are a thousand times as stiff as the plate of a root fitting, not as the stiffest part in it, the steel
       block of the hub: the whole turbine drifts and tilts by far more than its joints give, and links stiffer than they need to be
       would cost the digits that tell the two apart. */
    var KL = { k: 1e3 * STEEL.E * T.fit };
    if (ins) model.lines = ins.model.lines.slice();   // the hull's own parts come first: its stiffeners, face plates and struts
    var seams = F.seam(model, rotorRim(M, R, 1), KL);
    function onRear(x, y, z) { return near(y, O[1] + D / 2) && Math.max(rads[0](x, z), rads[1](x, z), rads[2](x, z)) < Rh + 1e-6; }
    var hubC = nearest(model, O[0], O[1] + D / 2, O[2]), rear = nodesWhere(model, onRear).filter(function (q) { return q !== hubC; });
    /* the tower: beams whose tube follows the width and the wall at their middle, or the cells made above */
    /* the floater first, so that the tower can stand on the top of its centre column */
    var hull = ins || (afloat ? floaterParts(model, level, KL.k, fl, skin, ['c0:6']) : null);
    if (ins) {
      /* the tower stands on the wall of the centre column, as wide as its foot: a node on its axis holds the top of that wall round, as the tower's flange does */
      ins.top = F.addNode(model, [0, 0, z0]);
      F.joint(model, ins.top, ins.rim, KL).lines.forEach(function (q) { model.lines[q].inside = true; });
    }
    var top, line = [], tubes = [];
    if (solid) top = F.addNode(model, [0, 0, T.H + z0]);
    else {
      var nb = [8, 16, 24][level]; line.push(hull ? hull.top : F.addNode(model, [0, 0, 0]));
      if (!model.lines) model.lines = [];
      for (i = 1; i <= nb; i++) {
        var zm = T.H * (i - 0.5) / nb, l = { kind: 'beam', a: line[i - 1], b: F.addNode(model, [0, 0, T.H * i / nb + z0]), sec: towerSec(zm, 1), E: STEEL.E, nu: STEEL.nu, rho: STEEL.rho, up: [1, 0, 0] };
        model.lines.push(l); line.push(l.b); tubes.push([l, zm]);
      }
      top = line[nb];
    }
    var jtHub = F.joint(model, hubC, rear, KL), jtTop = solid ? F.joint(model, top, ringTop, KL) : null;
    /* the shaft runs level from the hub to a post over the top of the tower, which holds it at the height of the hub; their mass is in the nacelle's */
    var post = F.addNode(model, [0, 0, T.H + T.rise + z0]);
    model.lines.push({ kind: 'beam', a: hubC, b: post, sec: B3.tube(T.shaft[0], T.shaft[1]), E: STEEL.E, nu: STEEL.nu, rho: 0, up: [0, 0, 1] });
    model.lines.push({ kind: 'beam', a: post, b: top, sec: B3.tube(T.shaft[0], T.shaft[1]), E: STEEL.E, nu: STEEL.nu, rho: 0, up: [1, 0, 0] });
    model.points = [{ n: top, m: T.mass }];
    var regions = [], tips = [], jtFoot = null, ballast = 0, fair = [], wl = [], bpts = [], dry = 0;
    function ballastAt(d) { return Math.max(0, AFLOAT.rhoW * B3.hullVolume(d) - dry); }   // what lets the whole float at the draft d
    if (hull) {
      /* the tower stands on the centre column; the cells of a solid tower are joined to its top as a flange would */
      if (solid) jtFoot = F.joint(model, hull.top, footAll, KL);
    }
    /* What stands on the floater w/ internal, by the materials set in Parameters: blades, root fittings, hub, nacelle and tower (kg). Its
       ballast makes way for it, as it does for the hull's own steel. */
    var areaR = [0, 0, 0];
    if (ins) { var eR = []; for (i = e0R; i < model.conn.length / 4; i++) eR.push(i); F.shellAreas(model, eR).forEach(function (a, q) { areaR[model.emat[e0R + q]] += a; }); }
    function stands(ms) {
      var s = T.mass + hubRho * hubV, m = ms[3];
      areaR.forEach(function (a, q) { s += a * ms[q].t * ms[q].rho; });
      if (solid) return s + towV * m.rho;
      tubes.forEach(function (q) { s += m.rho * towerSec(q[1], m.t / T.t0).A * T.H / tubes.length; });
      return s;
    }
    if (ins) {
      ballast = ins.sync(mats.slice(MO), 20, stands(mats)); ballastAt = ins.ballastAt;
      ins.model.points.forEach(function (q) { model.points.push(q); });
      regions = ins.regions.slice();
    } else if (hull) {
      /* ballast in the pontoons, as much as lets the whole float at the draft the hull is drawn for: what the hull pushes away, less all that is built so far */
      var wv = new Float64Array(model.X.length * 2); F.weight(model, [0, 0, -1], wv);
      for (i = 2; i < wv.length; i += 6) dry -= wv[i];
      ballast = ballastAt(20);
      bpts = Object.keys(hull.share).map(function (q) { var p = { n: +q, m: ballast * hull.share[q], inside: true }; model.points.push(p); return p; });
      hull.springs.forEach(function (q) { model.points.push(q); });
      fair = [1, 2, 3].map(function (c) { return hull.at['c' + c + ':2']; }); wl = [0, 1, 2, 3].map(function (c) { return hull.at['c' + c + ':4']; });
      ['Centre column', 'Outer column 1', 'Outer column 2', 'Outer column 3', 'Pontoon 1', 'Pontoon 2', 'Pontoon 3'].forEach(function (nm) {
        var more = { loads: ['f'], sup: /column/.test(nm) ? [S_FIX] : [] };
        regions.push(plates ? surface(model, nm, skin.blocks[nm], 1, more) : lineRegion(model, nm, hull.runs[nm], more));   // as solid cells a column is loaded and held at its bulkheads
      });   // a column can be held fast, as on a quay or on the sea bed
    } else {
      var foot;
      if (solid) { foot = lineRegion(model, 'Tower foot', ringFoot.concat(ringFoot[0]), { sup: [S_FIX, S_PIN] }); foot.nodes = footAll; }
      else { foot = lineRegion(model, 'Tower foot', [line[0], line[1]], { sup: [S_FIX] }); foot.nodes = [line[0]]; }
      regions.push(foot);
    }
    if (!solid) regions.push(lineRegion(model, 'Tower', line, { loads: ['f'] }));
    for (k = 0; k < 3; k++) (function (k) {
      function isTip(x, y, z) { return near(rads[k](x, z), R.tipR) && Math.hypot(x - O[0], z - O[2]) < R.tipR + 1; }   // no node of the floater, which lies further from the hub
      regions.push(edge(model, 'Tip ' + (k + 1), isTip, { loads: ['f'] }));
      tips = tips.concat(nodesWhere(model, isTip));
    })(k);
    for (k = 0; k < 3; k++) regions.push(surface(model, 'Blade ' + (k + 1), [R.winds[k]], -1, { loads: ['p'] }));
    var push = [0, 1, 2].map(function (q) { return { r: 'Tip ' + (q + 1), k: 'f', v: T.push, d: [0, 1, 0] }; }), wind = [0, 1, 2].map(function (q) { return { r: 'Blade ' + (q + 1), k: 'p', v: 0 }; });
    /* the beams of the tower follow the material and the wall typed for it */
    function sync(cfg) {
      var m = cfg.mats[3], kk = m.t / T.t0;
      if (ins) ins.sync(cfg.mats.slice(MO), draftOf(cfg), stands(cfg.mats)); else setDraft(cfg, bpts, ballastAt, hull);
      if (cells) { var f = model.solids.mat[2], mf = cfg.mats[4]; f.E = mf.E; f.nu = mf.nu; f.rho = mf.rho; }
      if (solid) { var c = model.solids.mat[1]; c.E = m.E; c.nu = m.nu; c.rho = m.rho; }
      else tubes.forEach(function (q) { q[0].E = m.E; q[0].nu = m.nu; q[0].rho = m.rho; q[0].sec = towerSec(q[1], kk); });
    }
    /* the push of the water at the draft set in Parameters, for a run with the own weight */
    function lift(Fv, cfg) { if (ins) ins.lift(Fv, cfg); else liftAt(Fv, hull, draftOf(cfg)); }
    /* the equal push on the three tips along the wind, when that is all that loads the turbine: its size, or 0 */
    function thrust(cfg) {
      var fs = [0, 1, 2].map(function (q) { return load(cfg, 'Tip ' + (q + 1), 'f'); });
      if (cfg.g || placed(cfg) || fs.some(function (f) { return !f; })) return 0;
      var live = cfg.loads.filter(function (q) { return q.v !== 0; });
      if (live.length !== 3 || !fs.every(function (f) { return live.indexOf(f) >= 0 && f.v === fs[0].v && f.d[0] === 0 && f.d[1] === 1 && f.d[2] === 0; })) return 0;
      return fs[0].v;
    }
    function tipsMove(res) { var mv = 0; tips.forEach(function (q) { mv += res.U[q * 6 + 1]; }); return mv / tips.length - res.U[hubC * 6 + 1]; }
    var common = { model: model, blocks: M.blocks, solidBlocks: sblocks, seams: seams, regions: regions, hold: [], mats: mats, heat: [0.4, 1000, 12e-6], sync: sync, top: top, hub: hubC, joints: [jtHub, jtTop, jtFoot], hull: hull, ballast: ballast };
    var about = 'A whole turbine with the size of a 15 MW machine, each part in its own kind of element, sized after the IEA 15 MW reference turbine. The blades are plates of 117 m with a 26 mm wall, shaped as the blade of that turbine: a round root 5.2 m across, thick near the root and widest, 5.77 m, at 27 m out, 65 t each. The hub is solid cells, a three-sided block, 7.94 m across where the blades start, that is as stiff as steel and, with the root fittings, weighs 190 t, as a hollow hub would. The shaft is a beam from the hub to a post over the top of the tower, which holds the hub 5.4 m above it and 11.35 m upwind, and the nacelle sits on the top as a mass of 631 t. The tower is a steel tube of 129.6 m, 10 m wide at the foot and 6.5 m at the top, with a wall from 60 to 30 mm: as beams, drawn as the tube they stand for, or as solid cells, one through the wall.';
    var simple = ' It is a simple turbine, not a real one: the blades are hollow shells of one glass laminate without the stiff carbon spar of a real blade, so they bend more and swing slower than real ones, the hub is a block where a real one is a hollow casting, and nothing turns.' + (solid ? ' As solid cells the tower has the wall it is drawn with; a wall typed for it counts again when it is beams.' : '');
    if (hull) return Object.assign(common, { afloat: lift, follow: hull.follow, water: { draft0: 20, range: AFLOAT.draft, ballastAt: ballastAt },
      def: { sup: {}, loads: push.concat(wind), g: 0 },
      text: about + (ins ? ' The tower stands on the centre column of the 3D floater w/ internal, held round by the tower\'s flange: the same mesh as in that example, with every plate, ring frame, web frame and bulkhead of the hull as shells, its stiffeners and face plates as beams set off from the plates they stand on, and its three struts as beams, ' + FIN.steelText() + ' t of steel in all. ' + FIN.lines(level) + 'It carries ' : ' The tower stands on the centre column of the 3D Floater: ') + (ins ? '' : plates || cells ? 'its four columns and three pontoons as ' + (cells ? 'solid cells, one through their wall' : 'plates') + ' of 50 mm steel, joined into one body and held in shape by a bulkhead at the levels of the frame but the decks of the outer columns, and its three struts as beams welded to the walls they meet, with ' : 'three outer columns, three pontoons and three struts as beams, drawn as the tubes and boxes they stand for, with ') + Math.round(ballast / 1e5) / 10 + ' thousand tonnes of ballast in the pontoons, which lets the whole float at 20 m draft; Water in Parameters sets another draft, and the ballast follows it' + (ins ? ', as it follows the thickness and the density typed for any part' : '') + '. Nothing is held fast, though Support can hold a column: each column stands on a spring for the water it pushes away as it sinks, and the three outer columns are held sideways at the fairleads by soft springs for the mooring, 75 kN/m in all. Each water spring sits on its column half way up the pontoons, where they join it' + (ins ? ', shared by the wall round the column there' : '') + '; on the picture it stands on two waves there, and a spring from each outer column out to a hatched mark of the sea bed marks its mooring. The rotor stands upwind and the wind blows along y. With the own weight on, the push of the water on the hull is a load too.' + simple + ' The floater leaves out the water that moves with the hull and the part of its stability that comes from where its weight sits, so take its tilt and its slow modes as rough.' + (ins ? ' Section shows the inside.' : ' Its steel is fixed for now.'),
      checks: function (cfg, res) {
        var out = [], P = thrust(cfg), GEO = B3.GEO; if (!P || (cfg.psup && cfg.psup.length) || Object.keys(cfg.sup).length) return out;
        /* a body on springs: all of the thrust goes to the mooring, and its moment about the fairlead level to the two outer columns beside the wind */
        var drift = 0, rise, ref, mom = 3 * P * (T.H + T.rise + z0 - GEO.colz[2]);
        if (ins) { drift = ins.drift(res.U); rise = ins.rise(3, res.U) - ins.rise(2, res.U); ref = ins.tilt(mom); }
        else {
          fair.forEach(function (q) { drift += res.U[q * 6 + 1] / 3; });
          var X = model.X, a = wl[2], b = wl[3], arm = X[3 * a + 1] - X[3 * b + 1]; rise = res.U[b * 6 + 2] - res.U[a * 6 + 2]; ref = 2 * mom / (B3.waterSpring(1, AFLOAT.rhoW) * arm);
        }
        out.push({ label: 'Drift of the floater along the wind', fe: drift, ref: 3 * P / (3 * AFLOAT.moor), unit: 'mm' });
        out.push({ label: 'Tilt of the floater: rise of the upwind outer column over the downwind one', fe: rise, ref: ref, unit: 'mm' });
        out.push({ label: 'Movement of the blade tips against the hub', fe: tipsMove(res), ref: bladeBeam(P, cfg.mats[0], cfg.mats[1], G), unit: 'mm' });
        return out;
      } });
    return Object.assign(common, {
      def: { sup: { 'Tower foot': 'fix' }, loads: push.concat(wind), g: 0 },
      text: about + ' The foot of the tower is held, the rotor stands upwind and the wind blows along y.' + simple,
      checks: function (cfg, res) {
        var out = [], P = thrust(cfg);
        if (!P || (cfg.sup['Tower foot'] || 'free') !== 'fix') return out;
        out.push({ label: 'Movement of the tower top', fe: res.U[top * 6 + 1], ref: towerTop(3 * P, cfg.mats[3], solid ? 1 : cfg.mats[3].t / T.t0), unit: 'mm' });
        out.push({ label: 'Movement of the blade tips against the hub', fe: tipsMove(res), ref: bladeBeam(P, cfg.mats[0], cfg.mats[1], G), unit: 'mm' });
        return out;
      } });
  }, { opts: [{ key: 'tower', label: 'Tower', choices: [['beam', 'Beam'], ['solid', 'Solid cells']] }, { key: 'floater', label: 'Floater', choices: [['inside', 'W/ internal'], ['beam', 'Beam'], ['plates', 'Plates'], ['solid', 'Solid cells'], ['none', 'None']] }], parts: [['Blades', 'Plates'], ['Hub', 'Solid cells'], ['Shaft', 'Beam'], ['Nacelle', 'Mass']] });

  /* The floater alone: the hull the wind turbine stands on, by itself on its water and mooring springs, as beams, plates or solid cells */
  add('hull', '3D Floater [cell/plate]', 'shell', 'A semi-submersible hull of four columns and three pontoons on water and mooring springs, as beams, plates or solid cells', function (level, opt) {
    var plates = opt.hull === 'plates', cells = opt.hull === 'solid', GEO = B3.GEO, M = new Mesh('shell'), i;
    var fl = B3.floater({ nPon: [3, 5, 8][level], nStrut: [2, 4, 6][level] }), nu = fl.E / (2 * fl.G) - 1, sconn = [], sblocks = [], skin = null;
    var mats = [{ name: 'Floater wall', t: AFLOAT.wall, E: fl.E, nu: nu, rho: fl.rho }];
    if (plates) skin = floaterSkin(M, fl, level, 0);
    else { mats[0].fixed = true; if (cells) skin = floaterBricks(M, fl, level, sconn, sblocks); }   // beams and cells are drawn with their wall, so it is not typed
    var model = M.done(mats);
    if (cells) model.solids = { conn: Int32Array.from(sconn), mat: [{ name: 'Floater', E: fl.E, nu: nu, rho: fl.rho }] };
    /* links a thousand times as stiff as the wall they hold, as under the turbine */
    var hull = floaterParts(model, level, 1e3 * fl.E * AFLOAT.wall, fl, skin), steel = model.lines.filter(function (l) { return l.kind === 'beam'; });
    /* ballast in the pontoons: what the hull pushes away at the draft it is drawn for, less what is built */
    var wv = new Float64Array(model.X.length * 2); F.weight(model, [0, 0, -1], wv);
    var dry = 0; for (i = 2; i < wv.length; i += 6) dry -= wv[i];
    function ballastAt(d) { return Math.max(0, AFLOAT.rhoW * B3.hullVolume(d) - dry); }   // what lets the whole float at the draft d
    var ballast = ballastAt(20);
    model.points = [];
    var bpts = Object.keys(hull.share).map(function (q) { var p = { n: +q, m: ballast * hull.share[q], inside: true }; model.points.push(p); return p; });
    hull.springs.forEach(function (q) { model.points.push(q); });
    var fair = [1, 2, 3].map(function (c) { return hull.at['c' + c + ':2']; }), wl = [0, 1, 2, 3].map(function (c) { return hull.at['c' + c + ':4']; }), regions = [];
    ['Centre column', 'Outer column 1', 'Outer column 2', 'Outer column 3', 'Pontoon 1', 'Pontoon 2', 'Pontoon 3'].forEach(function (nm) {
      var more = { loads: ['f'], sup: /column/.test(nm) ? [S_FIX] : [] };
      regions.push(plates ? surface(model, nm, skin.blocks[nm], 1, more) : lineRegion(model, nm, hull.runs[nm], more));
    });
    /* the steel typed for the wall is the steel of the beams and of the cells too */
    function sync(cfg) {
      var m = cfg.mats[0];
      setDraft(cfg, bpts, ballastAt, hull);
      steel.forEach(function (l) { l.E = m.E; l.nu = m.nu; l.rho = m.rho; });
      if (cells) { var c = model.solids.mat[0]; c.E = m.E; c.nu = m.nu; c.rho = m.rho; }
    }
    function lift(Fv, cfg) { liftAt(Fv, hull, draftOf(cfg)); }
    var kind = plates ? 'plates of 50 mm steel, joined into one body and held in shape by a bulkhead at the levels of the frame below the decks' : cells ? 'solid cells, one through their 50 mm wall, laid on the joined plates of the plates hull and joined as they are' : 'beams, drawn as the tubes and boxes they stand for';
    return { water: { draft0: 20, range: AFLOAT.draft, ballastAt: ballastAt }, model: model, blocks: M.blocks, solidBlocks: cells ? sblocks : undefined, regions: regions, hold: [], mats: mats, heat: [0.4, 1000, 12e-6], sync: sync, hull: hull, follow: hull.follow, ballast: ballast, afloat: lift,
      def: { sup: {}, loads: [{ r: 'Centre column', k: 'f', v: 30e3, d: [0, 1, 0] }], g: 0 },
      text: 'The 3D Floater by itself, the hull the wind turbine stands on: four columns and three pontoons as ' + kind + ', and three struts as beams' + (plates || cells ? ', welded to the walls they meet' : '') + '. ' + Math.round(ballast / 1e5) / 10 + ' thousand tonnes of ballast in the pontoons let it float at 20 m draft; Water in Parameters sets another draft, and the ballast follows it. Nothing is held fast, though Support can hold a column: each column stands on a spring for the water it pushes away as it sinks, and the three outer columns are held sideways at the fairleads by soft springs for the mooring, 75 kN/m in all. Each water spring sits on its column half way up the pontoons, where they join it; on the picture it stands on two waves there, and a spring from each outer column out to a hatched mark of the sea bed marks its mooring. A push on the centre column makes the hull drift on its mooring and tilt on its water springs, and the two checks are the balance of a body on springs. With the own weight on, the push of the water on the hull is a load too. The floater leaves out the water that moves with the hull and the part of its stability that comes from where its weight sits, so take its tilt and its slow modes as rough.',
      checks: function (cfg, res) {
        var out = [], f = load(cfg, 'Centre column', 'f');
        if (!f || !onlyLoads(cfg, ['Centre column:f']) || placed(cfg) || (cfg.psup && cfg.psup.length) || Object.keys(cfg.sup).length || f.d[0] !== 0 || f.d[1] !== 1 || f.d[2] !== 0) return out;
        /* the push sits at the middle of the column's height: all of it goes to the mooring, and its moment about the fairlead level to the two outer columns beside it */
        var drift = 0; fair.forEach(function (q) { drift += res.U[q * 6 + 1] / 3; });
        var X = model.X, a = wl[2], b = wl[3], arm = X[3 * a + 1] - X[3 * b + 1], ko = B3.waterSpring(1, AFLOAT.rhoW), h = (GEO.zk + GEO.zt) / 2 - GEO.colz[2];
        out.push({ label: 'Drift of the floater along the push', fe: drift, ref: f.v / (3 * AFLOAT.moor), unit: 'mm' });
        out.push({ label: 'Tilt of the floater: rise of the outer column behind the push over the one ahead', fe: res.U[b * 6 + 2] - res.U[a * 6 + 2], ref: 2 * f.v * h / (ko * arm), unit: 'mm' });
        return out;
      } };
  }, { opts: [{ key: 'hull', label: 'Columns and pontoons', choices: [['plates', 'Plates'], ['beam', 'Beam'], ['solid', 'Solid cells']] }], parts: [['Struts', 'Beam'], ['Ballast', 'Mass'], ['Water and mooring', 'Springs']] });

  /* 5b. The 3D floater w/ internal: the floater with every plate, stiffener and frame of its inside (inmodel3s.js) */
  add('inside', '3D floater w/ internal', 'shell', 'The 3D Floater with its inside: every plate, stiffener, frame and bulkhead, on water and mooring springs', function (level, opt) {
    return FIN.build(level, opt, finShare());
  }, { parts: [['Plates', 'Shells'], ['Stiffeners and face plates', 'Beams, set off'], ['Struts', 'Beam'], ['Ballast', 'Mass'], ['Water and mooring', 'Springs']] });

  /* 6. Solid cantilever */
  add('beam', 'Solid cantilever', 'solid', 'Steel bar 2 m long, 200 x 400 mm, loaded at the end', function (level) {
    var L = 2, b = 0.2, h = 0.4, n = [[10, 1, 2], [20, 2, 4], [30, 3, 6]][level], mats = [Object.assign({ name: 'Steel' }, STEEL)], M = new Mesh('solid');
    M.brick('Bar', lin(n[0]), lin(n[1]), lin(n[2]), function (s, r, t) { return [L * s, b * (r - 0.5), h * (t - 0.5)]; }, 0);
    var model = M.done(mats), skin = outside(model);
    var regions = [
      sface(model, skin, 'Built-in end', function (x) { return near(x, 0); }, { sup: [S_FIX], n: [-1, 0, 0] }),
      sface(model, skin, 'Free end', function (x) { return near(x, L); }, { loads: ['f', 'p'], n: [1, 0, 0] }),
      sface(model, skin, 'Top', function (x, y, z) { return near(z, h / 2); }, { loads: ['p', 'f'], n: [0, 0, 1] }),
      sface(model, skin, 'Bottom', function (x, y, z) { return near(z, -h / 2); }, { loads: ['p'], n: [0, 0, -1] }),
      sface(model, skin, 'Front', function (x, y) { return near(y, -b / 2); }, { loads: ['p'], n: [0, -1, 0] }),
      sface(model, skin, 'Back', function (x, y) { return near(y, b / 2); }, { loads: ['p'], n: [0, 1, 0] })];
    var tip = nearest(model, L, 0, 0), midTop = nearest(model, L / 2, 0, h / 2);
    return { model: model, blocks: M.blocks, regions: regions, hold: [], mats: mats, skin: skin,
      def: { sup: { 'Built-in end': 'fix' }, loads: [{ r: 'Free end', k: 'f', v: 100e3, d: [0, 0, -1] }], g: 0 },
      text: 'Beam theory with shear. The stress is compared at mid-length, because the sharp corner at the built-in end has no finite answer.',
      checks: function (cfg, res, pick) {
        var out = [], m = cfg.mats[0], f = load(cfg, 'Free end', 'f');
        if (!f || !onlyLoads(cfg, ['Free end:f']) || (cfg.sup['Built-in end'] || 'free') !== 'fix' || f.d[2] !== -1) return out;
        var I = b * h * h * h / 12, G = m.E / (2 * (1 + m.nu)), kap = 10 * (1 + m.nu) / (12 + 11 * m.nu), P = f.v;
        out.push({ label: 'Drop of the free end', fe: -res.U[tip * 3 + 2], ref: P * L * L * L / (3 * m.E * I) + P * L / (kap * G * b * h), unit: 'mm' });
        out.push({ label: 'Bending stress on top, mid-length', fe: abs(pick.solid(midTop, 0)), ref: P * (L / 2) * (h / 2) / I, unit: 'MPa' });
        return out;
      } };
  });

  /* 7. Plate with a hole, pulled */
  add('hole', 'Plate with a hole', 'solid', 'Steel strip 500 mm wide with a 100 mm hole, pulled', function (level) {
    var Lh = 0.75, c = 0.25, a = 0.05, th = 0.02, ns = [4, 6, 8][level], nr = [8, 10, 12][level], nx = [4, 6, 8][level], nt = [1, 2, 2][level];
    var mats = [Object.assign({ name: 'Steel' }, STEEL)], M = new Mesh('solid'), Rg = graded(nr, [10, 12, 20][level]), Xg = graded(nx, 2.5), Sg = lin(ns), Tg = lin(nt), sx, sy;
    function z(t) { return th * (t - 0.5); }
    /* a quarter of the middle square in two fans, and the plain strip beyond it; mirrored into the other three quarters */
    for (sx = 1; sx >= -1; sx -= 2) for (sy = 1; sy >= -1; sy -= 2) (function (sx, sy) {
      var flip = sx * sy < 0;
      function fan1(r, s, t) { if (flip) s = 1 - s; var an = s * PI / 4, p = [a * Math.cos(an), a * Math.sin(an)], o = [c, c * s]; return [sx * (p[0] + r * (o[0] - p[0])), sy * (p[1] + r * (o[1] - p[1])), z(t)]; }
      function fan2(r, s, t) { if (flip) s = 1 - s; var an = PI / 4 + s * PI / 4, p = [a * Math.cos(an), a * Math.sin(an)], o = [c * (1 - s), c]; return [sx * (p[0] + r * (o[0] - p[0])), sy * (p[1] + r * (o[1] - p[1])), z(t)]; }
      function strip(u, s, t) { if (flip) s = 1 - s; return [sx * (c + u * (Lh - c)), sy * c * s, z(t)]; }
      M.brick('Middle', Rg, Sg, Tg, fan1, 0); M.brick('Middle', Rg, Sg, Tg, fan2, 0); M.brick('Strip', Xg, Sg, Tg, strip, 0);
    })(sx, sy);
    var model = M.done(mats), skin = outside(model);
    var regions = [
      sface(model, skin, 'Left end', function (x) { return near(x, -Lh); }, { sup: [S_FIX], loads: ['f'], n: [-1, 0, 0] }),
      sface(model, skin, 'Right end', function (x) { return near(x, Lh); }, { sup: [S_FIX], loads: ['f'], n: [1, 0, 0] }),
      sface(model, skin, 'Hole', function (x, y) { return abs(Math.hypot(x, y) - a) < 1e-5; }, { loads: ['p'] })];
    var topOfHole = nearest(model, 0, a, 0), area = 2 * c * th;
    return { model: model, blocks: M.blocks, regions: regions, hold: [], mats: mats, skin: skin,
      def: { sup: { 'Left end': 'fix' }, loads: [{ r: 'Right end', k: 'f', v: 1e6, d: [1, 0, 0] }], g: 0 },
      text: 'Stress concentration at a round hole in a strip of finite width (Peterson; fit by Heywood). The pull of 1000 kN is 100 MPa on the full section.',
      checks: function (cfg, res, pick) {
        var out = [], f = load(cfg, 'Right end', 'f');
        if (!f || !onlyLoads(cfg, ['Right end:f']) || (cfg.sup['Left end'] || 'free') !== 'fix' || cfg.sup['Right end'] || abs(f.d[0]) !== 1) return out;
        var dw = a / c, s1 = 1 - dw, ktn = 2 + 0.284 * s1 - 0.6 * s1 * s1 + 1.32 * s1 * s1 * s1;
        out.push({ label: 'Largest stress at the hole', fe: abs(pick.solid(topOfHole, 0)), ref: ktn / (1 - dw) * f.v / area, unit: 'MPa' });
        return out;
      } };
  });

  /* 8. Thick cylinder under internal pressure (a quarter of it) */
  add('pipe', 'Thick pipe', 'solid', 'Quarter of a thick steel pipe with pressure inside', function (level) {
    var a = 0.5, b = 1, H = 0.5, n = [[4, 8, 2], [8, 16, 3], [12, 24, 4]][level], mats = [Object.assign({ name: 'Steel' }, STEEL)], M = new Mesh('solid');
    M.brick('Pipe', lin(n[0]), lin(n[1]), lin(n[2]), function (r, s, t) { var R = a + (b - a) * r, an = s * PI / 2; return [R * Math.cos(an), R * Math.sin(an), H * t]; }, 0);
    var model = M.done(mats), skin = outside(model), slide = function (m) { return { k: 'sym', label: 'Symmetry (sliding)', m: m }; };
    var regions = [
      sface(model, skin, 'Cut face X', function (x) { return near(x, 0); }, { sup: [slide(UX), S_FIX], n: [-1, 0, 0] }),
      sface(model, skin, 'Cut face Y', function (x, y) { return near(y, 0); }, { sup: [slide(UY), S_FIX], n: [0, -1, 0] }),
      sface(model, skin, 'Bottom', function (x, y, z) { return near(z, 0); }, { sup: [slide(UZ), S_FIX], n: [0, 0, -1] }),
      sface(model, skin, 'Top', function (x, y, z) { return near(z, H); }, { sup: [slide(UZ)], loads: ['p'], n: [0, 0, 1] }),
      sface(model, skin, 'Bore', function (x, y) { return abs(Math.hypot(x, y) - a) < 1e-5; }, { loads: ['p'] }),
      sface(model, skin, 'Outside', function (x, y) { return abs(Math.hypot(x, y) - b) < 1e-5; }, { loads: ['p'] })];
    var bore = nearest(model, a, 0, H / 2);
    return { model: model, blocks: M.blocks, regions: regions, hold: [], mats: mats, skin: skin,
      def: { sup: { 'Cut face X': 'sym', 'Cut face Y': 'sym', Bottom: 'sym' }, loads: [{ r: 'Bore', k: 'p', v: 10e6 }], g: 0 },
      text: 'The Lame solution for a thick cylinder with open ends. The three cut faces slide in their own planes, which stands for the rest of the pipe.',
      checks: function (cfg, res, pick) {
        var out = [], p = load(cfg, 'Bore', 'p'), m = cfg.mats[0];
        if (!p || !onlyLoads(cfg, ['Bore:p']) || !sameSup(cfg, ['Cut face X', 'Cut face Y', 'Bottom'], 'sym') || cfg.sup.Top) return out;
        var k = (b * b + a * a) / (b * b - a * a);
        out.push({ label: 'Hoop stress at the bore', fe: abs(pick.solid(bore, 1)), ref: p.v * k, unit: 'MPa' });
        out.push({ label: 'Growth of the bore radius', fe: res.U[bore * 3], ref: p.v * a / m.E * (k + m.nu), unit: 'mm' });
        return out;
      } };
  });

  /* ---------- running an example ---------- */
  function build(id, level, want) {
    var it = LIST.filter(function (x) { return x.id === id; })[0]; if (!it) return null;
    var opt = optionsOf(id, want), ex = it.build(level === undefined ? 1 : level, opt); ex.id = id; ex.opt = opt; ex.title = it.title; ex.kind = it.kind; ex.sub = it.sub; ex.level = level === undefined ? 1 : level;
    ex.byName = {}; ex.regions.forEach(function (r, i) { r.index = i; ex.byName[r.name] = r; });
    return ex;
  }
  /* A fresh copy of the settings an example starts with. */
  function defaults(ex) {
    var c = { sup: Object.assign({}, ex.def.sup), loads: ex.def.loads.map(function (l) { var c = Object.assign({}, l); if (l.d) c.d = l.d.slice(); return c; }), g: ex.def.g, mats: ex.mats.map(function (m) { return Object.assign({}, m); }) };
    if (ex.water) c.draft = ex.water.draft0;   // a floater starts at the draft it is drawn for
    if (ex.def.pts) c.pts = ex.def.pts.map(function (p) { var o = Object.assign({ lv: ex.level }, p); o.at = p.at.slice(); if (Array.isArray(p.d)) o.d = p.d.slice(); return o; });   // loads that start on single nodes
    return c;
  }
  /* ---------- loads on single nodes, element edges and element faces ----------
     A placed load: { t: 'n' node, 'e' element edge, 'f' element face, at: [x, y, z] (the node, the middle of the edge or of the face),
     v: its size (N, N/m or Pa), d: 'n' along the normal of the face or [dx, dy, dz] (any length but zero), s: +1 or -1, the side a shell is pushed from }.
     The edges and faces offered are those of the elements: every one on a shell, the outside skin on a solid. */
  function pickList(ex) {
    if (ex._pk) return ex._pk;
    var model = ex.model, X = model.X, c = model.conn, shell = ex.kind === 'shell', faces = [], quads = [], seen = new Set(), edges = [], i, k;
    if (shell) for (i = 0; i < c.length / 4; i++) { faces.push(i); quads.push([c[4 * i], c[4 * i + 1], c[4 * i + 2], c[4 * i + 3]]); }
    else (ex.skin || outside(model)).forEach(function (q) { faces.push(q); quads.push(F.FACE[q[1]].map(function (j) { return c[8 * q[0] + j]; })); });
    var fmid = new Float64Array(3 * quads.length);
    quads.forEach(function (n, j) {
      for (k = 0; k < 4; k++) {
        fmid[3 * j] += X[3 * n[k]] / 4; fmid[3 * j + 1] += X[3 * n[k] + 1] / 4; fmid[3 * j + 2] += X[3 * n[k] + 2] / 4;
        var a = n[k], b = n[(k + 1) % 4], key = a < b ? a * 1e7 + b : b * 1e7 + a;
        if (a !== b && !seen.has(key)) { seen.add(key); edges.push(Math.min(a, b), Math.max(a, b)); }
      }
    });
    var lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (i = 0; i < X.length; i++) { lo[i % 3] = Math.min(lo[i % 3], X[i]); hi[i % 3] = Math.max(hi[i % 3], X[i]); }
    ex._pk = { faces: faces, quads: quads, fmid: fmid, edges: edges, tol: 1e-6 * (Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) || 1) };
    return ex._pk;
  }
  function nearestNode(ex, at) { return nearest(ex.model, at[0], at[1], at[2]); }
  /* The node, edge or face a placed load sits on, or null when there is none at that spot in this mesh.
     node: { n }, edge: { a, b, len }, face: { f: index in the list, el: shell element or [element, face], q: its four nodes } */
  function pickEnt(ex, p) {
    var X = ex.model.X, L = pickList(ex), at = p.at, i, best = -1, bd = Infinity;
    function d2(x, y, z) { return (x - at[0]) * (x - at[0]) + (y - at[1]) * (y - at[1]) + (z - at[2]) * (z - at[2]); }
    if (p.t === 'n') { var n = nearestNode(ex, at); return n >= 0 && d2(X[3 * n], X[3 * n + 1], X[3 * n + 2]) <= L.tol * L.tol ? { n: n, key: 'n' + n } : null; }
    if (p.t === 'e') {
      var E = L.edges;
      for (i = 0; i < E.length; i += 2) { var a = E[i], b = E[i + 1], q = d2((X[3 * a] + X[3 * b]) / 2, (X[3 * a + 1] + X[3 * b + 1]) / 2, (X[3 * a + 2] + X[3 * b + 2]) / 2); if (q < bd) { bd = q; best = i; } }
      if (best < 0 || bd > L.tol * L.tol) return null;
      var a1 = E[best], b1 = E[best + 1];
      return { a: a1, b: b1, len: Math.hypot(X[3 * a1] - X[3 * b1], X[3 * a1 + 1] - X[3 * b1 + 1], X[3 * a1 + 2] - X[3 * b1 + 2]), key: 'e' + a1 + '_' + b1 };
    }
    if (p.t === 'f') {
      var M = L.fmid;
      for (i = 0; i < L.quads.length; i++) { var r = d2(M[3 * i], M[3 * i + 1], M[3 * i + 2]); if (r < bd) { bd = r; best = i; } }
      if (best < 0 || bd > L.tol * L.tol) return null;
      return { f: best, el: L.faces[best], q: L.quads[best], key: 'f' + best };
    }
    return null;
  }
  /* The unit direction a placed load pushes in, at the entity it sits on. */
  function pickDir(ex, p, ent) {
    if (Array.isArray(p.d)) { var l = Math.hypot(p.d[0], p.d[1], p.d[2]); return [p.d[0] / l, p.d[1] / l, p.d[2] / l]; }
    if (p.d === 'w') { var w = windOn(ex, p, ent); return w.u; }
    var X = ex.model.X;
    if (ex.kind === 'shell') { var R = F.frame4(F.elemX(ex.model, ent.el, 4)).R, s = p.s === -1 ? -1 : 1; return [s * R[6], s * R[7], s * R[8]]; }
    /* a solid: pressure pushes into it, against the outward normal of the face at its middle (the corners turn anticlockwise seen from outside) */
    var P = ent.q.map(function (n) { return [X[3 * n], X[3 * n + 1], X[3 * n + 2]]; }), a = [0, 0, 0], b = [0, 0, 0], k;
    for (k = 0; k < 3; k++) { a[k] = (P[1][k] + P[2][k] - P[0][k] - P[3][k]) / 4; b[k] = (P[2][k] + P[3][k] - P[0][k] - P[1][k]) / 4; }
    var c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], cl = Math.hypot(c[0], c[1], c[2]) || 1;
    return [-c[0] / cl, -c[1] / cl, -c[2] / cl];
  }
  /* Wind on a face: it pushes only on a face that looks into the wind, along the normal and into the face,
     with p·max(0, −n·d) where n is the outward normal and d the way the wind blows. A shell has two sides, so the side that looks into the wind takes it.
     Returns { f: the pressure that acts, u: the unit way it pushes }. */
  function windOn(ex, p, ent) {
    var d = p.wd, dl = Math.hypot(d[0], d[1], d[2]), n;
    d = [d[0] / dl, d[1] / dl, d[2] / dl];
    if (ex.kind === 'shell') { var R = F.frame4(F.elemX(ex.model, ent.el, 4)).R; n = [R[6], R[7], R[8]]; }
    else { var q = pickDir(ex, { t: 'f', d: 'n' }, ent); n = [-q[0], -q[1], -q[2]]; }
    var c = n[0] * d[0] + n[1] * d[1] + n[2] * d[2];
    if (ex.kind === 'shell') { var sg = c >= 0 ? 1 : -1; return { f: Math.abs(c) > 1e-9 ? p.v * Math.abs(c) : 0, u: [sg * n[0], sg * n[1], sg * n[2]], c: c }; }
    return { f: -c > 1e-9 ? -p.v * c : 0, u: [-n[0], -n[1], -n[2]], c: c };
  }
  /* Adds the nodal forces of a placed load to F (consistent forces: half of q·L to each end of an edge, the face integrated at 2x2 points). Returns the total force, or null. */
  function pickForce(ex, p, Fv) {
    var model = ex.model, nd = ex.kind === 'shell' ? 6 : 3, ent = pickEnt(ex, p), k;
    if (!ent || !(p.v > 0) || (p.d === 'w' && (p.t !== 'f' || !Array.isArray(p.wd)))) return null;
    var u = pickDir(ex, p, ent), tot = [0, 0, 0], G = new Float64Array(Fv.length);
    if (p.d === 'w') {
      var w = windOn(ex, p, ent), tr = [w.f * w.u[0], w.f * w.u[1], w.f * w.u[2]];
      if (w.f > 0) { if (ex.kind === 'shell') F.shellArea(model, [ent.el], tr, G); else F.solidFace(model, [ent.el], 't', tr, G); }
    }
    else if (p.t === 'n') for (k = 0; k < 3; k++) G[ent.n * nd + k] += p.v * u[k];
    else if (p.t === 'e') for (k = 0; k < 3; k++) { var h = p.v * ent.len * u[k] / 2; G[ent.a * nd + k] += h; G[ent.b * nd + k] += h; }
    else if (ex.kind === 'shell') { if (p.d === 'n') F.shellPressure(model, [ent.el], p.v * (p.s === -1 ? -1 : 1), G); else F.shellArea(model, [ent.el], [p.v * u[0], p.v * u[1], p.v * u[2]], G); }
    else { if (p.d === 'n') F.solidFace(model, [ent.el], 'p', p.v, G); else F.solidFace(model, [ent.el], 't', [p.v * u[0], p.v * u[1], p.v * u[2]], G); }
    for (var i = 0; i < G.length; i++) if (G[i]) { Fv[i] += G[i]; if (i % nd < 3) tot[i % nd] += G[i]; }
    return tot;
  }
  /* the nodes of a picked node, edge or face, and how a support placed there holds them */
  var PSUP = { fix: ALL, pin: PIN, x: UX, y: UY, z: UZ };
  function pickNodes(ent) { return !ent ? [] : ent.n !== undefined ? [ent.n] : ent.q ? ent.q.slice() : [ent.a, ent.b]; }
  function pickHold(ex, s, fix, nd) {
    var m = PSUP[s && s.k]; if (!m) return 0;
    var ns = pickNodes(pickEnt(ex, s));
    ns.forEach(function (n) { for (var d = 0; d < nd; d++) if (m >> d & 1) fix[n * nd + d] = 1; });
    return ns.length;
  }
  function supportOf(r, key) { for (var i = 0; i < r.sup.length; i++) if (r.sup[i].k === key) return r.sup[i]; return null; }
  /* noWeight: leave the own weight out (it is then added by whoever solves, see run and runBg). */
  function conditions(ex, cfg, noWeight) {
    var model = ex.model, nd = ex.kind === 'shell' ? 6 : 3, nn = model.X.length / 3, fix = new Uint8Array(nn * nd), Fv = new Float64Array(nn * nd), d, i, total = [0, 0, 0];
    model.mat = cfg.mats;
    if (ex.sync) ex.sync(cfg);
    ex.hold.forEach(function (h) { for (d = 0; d < nd; d++) if (h[1] >> d & 1) fix[h[0] * nd + d] = 1; });
    ex.regions.forEach(function (r) {
      var s = supportOf(r, cfg.sup[r.name]); if (!s) return;
      r.nodes.forEach(function (n) { for (d = 0; d < nd; d++) if (s.m >> d & 1) fix[n * nd + d] = 1; });
    });
    if (Array.isArray(cfg.psup)) cfg.psup.forEach(function (s) { pickHold(ex, s, fix, nd); });
    cfg.loads.forEach(function (l) {
      var r = ex.byName[l.r]; if (!r || !l.v) return;
      if (l.k === 'q') { r.torque(Fv, l.v); return; }
      if (ex.kind === 'shell') {
        if (l.k === 'p') F.shellPressure(model, r.elems, l.v * r.up, Fv);
        else if (l.k === 'h') { var top = l.top === undefined ? Infinity : l.top; F.shellPressure(model, r.elems, function (x, y, z) { return r.up * l.v * Math.max(0, top - z); }, Fv); }
        else if (l.k === 'w') F.shellArea(model, r.elems, [0, 0, -l.v], Fv);
        else if (l.k === 'f') {
          var v = [l.d[0] * l.v, l.d[1] * l.v, l.d[2] * l.v];
          if (r.type === 'face') F.shellArea(model, r.elems, [v[0] / r.size, v[1] / r.size, v[2] / r.size], Fv);
          else for (i = 0; i < r.segs.length; i += 2) { var a = r.segs[i], b = r.segs[i + 1], len = Math.hypot(model.X[3 * a] - model.X[3 * b], model.X[3 * a + 1] - model.X[3 * b + 1], model.X[3 * a + 2] - model.X[3 * b + 2]) / r.size / 2; for (d = 0; d < 3; d++) { Fv[a * 6 + d] += v[d] * len; Fv[b * 6 + d] += v[d] * len; } }
        }
      } else {
        if (l.k === 'p') F.solidFace(model, r.faces, 'p', l.v, Fv);
        else if (l.k === 'f') F.solidFace(model, r.faces, 't', [l.d[0] * l.v / r.size, l.d[1] * l.v / r.size, l.d[2] * l.v / r.size], Fv);
      }
    });
    if (Array.isArray(cfg.pts)) cfg.pts.forEach(function (p) { pickForce(ex, p, Fv); });
    if (cfg.g && !noWeight) F.weight(model, GRAV, Fv);
    if (cfg.g && ex.afloat) ex.afloat(Fv, cfg);   // a body in the water: its weight comes with the push of the water on the hull
    /* a node of a frame that stands apart from the hull hands what is put on it, and its hold, to its ring, and is itself held still */
    (ex.follow || []).forEach(function (f) {
      for (d = 0; d < 3; d++) {
        var v = Fv[f.n * nd + d]; if (v) { f.to.forEach(function (n) { Fv[n * nd + d] += v / f.to.length; }); Fv[f.n * nd + d] = 0; }
        if (fix[f.n * nd + d]) f.to.forEach(function (n) { fix[n * nd + d] = 1; });
      }
      for (d = 0; d < nd; d++) fix[f.n * nd + d] = 1;
    });
    return sums({ fix: fix, F: Fv, total: total, gross: 0, nd: nd });
  }
  var GRAV = [0, 0, -9.81];
  /* the sum of the loads in each direction, and of their sizes */
  function sums(bc) {
    var Fv = bc.F, nd = bc.nd, nn = Fv.length / nd, total = [0, 0, 0], gross = 0, i, d;
    for (i = 0; i < nn; i++) for (d = 0; d < 3; d++) { total[d] += Fv[i * nd + d]; gross += abs(Fv[i * nd + d]); }
    bc.total = total; bc.gross = gross;
    return bc;
  }

  /* ---------- stresses: element centres to the nodes of each block ----------
     Along each direction of a block, a value at a node is the straight line through the two nearest centres:
     between two elements inside, carried outward at the ends. Blocks are not mixed for shells, so a fold stays sharp. */
  function sizes(ex, b) {
    var model = ex.model, X = model.X, c = model.conn, dim = b.dim, nen = dim.length === 2 ? 4 : 8, out = [], ax, e, k;
    var mids = nen === 4 ? [[[3, 0], [1, 2]], [[0, 1], [2, 3]]] : [[[0, 3, 7, 4], [1, 2, 6, 5]], [[0, 1, 5, 4], [3, 2, 6, 7]], [[0, 1, 2, 3], [4, 5, 6, 7]]];
    for (ax = 0; ax < dim.length; ax++) {
      var h = new Float64Array(dim[ax]), cnt = new Float64Array(dim[ax]);
      for (e = 0; e < b.ne; e++) {
        var idx = [e % dim[0], Math.floor(e / dim[0]) % dim[1], dim.length === 3 ? Math.floor(e / (dim[0] * dim[1])) : 0], pa = [0, 0, 0], pb = [0, 0, 0], sA = mids[ax][0], sB = mids[ax][1];
        for (k = 0; k < sA.length; k++) for (var d = 0; d < 3; d++) { pa[d] += X[3 * c[(b.e0 + e) * nen + sA[k]] + d]; pb[d] += X[3 * c[(b.e0 + e) * nen + sB[k]] + d]; }
        h[idx[ax]] += Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]) / sA.length; cnt[idx[ax]]++;
      }
      for (k = 0; k < dim[ax]; k++) h[k] /= cnt[k];
      out.push(h);
    }
    return out;
  }
  /* One pass along one direction: `src` has `n` entries along `ax`, the result has n + 1.
     Inside, a node takes the straight line between the two centres beside it. At an end it takes the curve through the
     three nearest centres (a straight line when there are only two), so a steep rise toward a free surface is not cut short. */
  function spread(src, shape, ax, h, wrap, ncomp) {
    var n = shape[ax], out = shape.slice(); out[ax] = n + 1;
    var total = out[0] * out[1] * (out[2] || 1), dst = new Float64Array(total * ncomp), st = [1, shape[0], shape[0] * shape[1]], so = [1, out[0], out[0] * out[1]];
    var o1 = (ax + 1) % 3, o2 = (ax + 2) % 3, n1 = shape[o1] || 1, n2 = shape[o2] || 1, i, a, b, c, W = [];
    function end(i0, step) {   // weights of the centres i0, i0 + step, i0 + 2 step for the value at the outer side of element i0
      var x0 = h[i0] / 2, x1 = h[i0] + h[i0 + step] / 2;
      if (n < 3 || !QUAD) return [[i0, x1 / (x1 - x0)], [i0 + step, -x0 / (x1 - x0)]];
      var x2 = h[i0] + h[i0 + step] + h[i0 + 2 * step] / 2;
      return [[i0, x1 * x2 / ((x0 - x1) * (x0 - x2))], [i0 + step, x0 * x2 / ((x1 - x0) * (x1 - x2))], [i0 + 2 * step, x0 * x1 / ((x2 - x0) * (x2 - x1))]];
    }
    for (i = 0; i <= n; i++) {
      if (n === 1) W.push([[0, 1]]);
      else if (i > 0 && i < n) W.push([[i - 1, h[i] / (h[i - 1] + h[i])], [i, h[i - 1] / (h[i - 1] + h[i])]]);
      else if (wrap) W.push([[n - 1, h[0] / (h[n - 1] + h[0])], [0, h[n - 1] / (h[n - 1] + h[0])]]);
      else W.push(i === 0 ? end(0, 1) : end(n - 1, -1));
    }
    for (a = 0; a < n1; a++) for (b = 0; b < n2; b++) {
      var base = a * st[o1] + b * st[o2], bout = a * so[o1] + b * so[o2];
      for (i = 0; i <= n; i++) {
        var po = (bout + i * so[ax]) * ncomp, w = W[i];
        for (var k = 0; k < w.length; k++) { var ps = (base + w[k][0] * st[ax]) * ncomp, wk = w[k][1]; for (c = 0; c < ncomp; c++) dst[po + c] += wk * src[ps + c]; }
      }
    }
    return { v: dst, shape: out };
  }
  /* cen: the values at the element centres, when they have been worked out already */
  /* The solid cells that a shell example carries beside its mesh: their stresses at the nodes, six a node, brought from the cell
     centres as `recover` does for a solid example; NaN at a node no cell has. */
  function solidNodes(ex, cen) {
    var m = ex.model, ne = m.conn.length / 4, nn = m.X.length / 3, sum = new Float64Array(nn * 6), cnt = new Float64Array(nn), view = { model: { X: m.X, conn: m.solids.conn } }, i, c;
    if (!ex.solidBlocks) return F.solidNodal(m, null, cen);
    ex.solidBlocks.forEach(function (b) {
      var h = b.h || (b.h = sizes(view, b)), cur = { v: cen.subarray((ne + b.e0) * 6, (ne + b.e0 + b.ne) * 6), shape: b.dim.slice() }, ax;
      for (ax = 0; ax < 3; ax++) cur = spread(cur.v, cur.shape, ax, h[ax], false, 6);
      for (var q = 0; q < b.nodes.length; q++) { var n = b.nodes[q]; cnt[n]++; for (c = 0; c < 6; c++) sum[n * 6 + c] += cur.v[q * 6 + c]; }
    });
    for (i = 0; i < nn; i++) for (c = 0; c < 6; c++) sum[i * 6 + c] = cnt[i] ? sum[i * 6 + c] / cnt[i] : NaN;
    return sum;
  }
  function recover(ex, U, cen) {
    if (!cen) cen = F.centres(ex.model, U);
    var shell = ex.kind === 'shell', nn = ex.model.X.length / 3, per = [], sum = shell ? null : new Float64Array(nn * 6), cnt = shell ? null : new Float64Array(nn);
    ex.blocks.forEach(function (b) {
      /* a free block (shell elements in no grid): each element's corners take the values at its centre, in its own axes */
      if (b.free) { var fv = new Float64Array(b.ne * 24), fe, fk, fc; for (fe = 0; fe < b.ne; fe++) for (fk = 0; fk < 4; fk++) for (fc = 0; fc < 6; fc++) fv[(4 * fe + fk) * 6 + fc] = cen[(b.e0 + fe) * 6 + fc]; per.push(fv); return; }
      var h = b.h || (b.h = sizes(ex, b)), cur = { v: cen.subarray(b.e0 * 6, (b.e0 + b.ne) * 6), shape: [b.dim[0], b.dim[1], b.dim[2] || 1] }, ax;
      for (ax = 0; ax < b.dim.length; ax++) cur = spread(cur.v, cur.shape, ax, h[ax], ax === 0 && b.wrap, 6);
      if (shell) { per.push(cur.v); return; }
      for (var i = 0; i < b.nodes.length; i++) { var n = b.nodes[i]; cnt[n]++; for (var c = 0; c < 6; c++) sum[n * 6 + c] += cur.v[i * 6 + c]; }
    });
    if (!shell) for (var i = 0; i < nn; i++) if (cnt[i]) for (var c = 0; c < 6; c++) sum[i * 6 + c] /= cnt[i];
    return { blocks: per, nodal: sum };
  }
  /* Membrane plus or minus bending stress of a shell at a block node: side +1 top, -1 bottom, 0 mid-surface. Returns [sx, sy, txy] in the element's own axes. */
  function shellStress(v, i, t, side) { var o = i * 6, k = side * 6 / (t * t); return [v[o] / t + k * v[o + 3], v[o + 1] / t + k * v[o + 4], v[o + 2] / t + k * v[o + 5]]; }
  function blockIndex(b, node) { for (var i = 0; i < b.nodes.length; i++) if (b.nodes[i] === node) return i; return -1; }

  /* ---------- stress components for colouring ----------
     Global axes x y z. A shell gives its stresses along its own surface, so they are turned into x y z; the stress square to its faces is zero (plane stress).
     Order of the six: xx, yy, zz, xy, yz, zx, as the bricks give them. */
  var COMP = ['xx', 'yy', 'zz', 'xy', 'yz', 'zx'], PAIR = [[0, 0], [1, 1], [2, 2], [0, 1], [1, 2], [2, 0]];
  /* the largest and smallest principal stress of the six components */
  function principal(s) {
    var a = s[0], b = s[1], c = s[2], d = s[3], e = s[4], f = s[5], off = d * d + e * e + f * f, q = (a + b + c) / 3;
    if (off <= 1e-24 * (a * a + b * b + c * c + 1e-300)) return [Math.max(a, b, c), Math.min(a, b, c)];
    var p = sqrt(((a - q) * (a - q) + (b - q) * (b - q) + (c - q) * (c - q) + 2 * off) / 6);
    var A = (a - q) / p, B = (b - q) / p, C = (c - q) / p, Dd = d / p, Ee = e / p, Ff = f / p;
    var r = (A * (B * C - Ee * Ee) - Dd * (Dd * C - Ee * Ff) + Ff * (Dd * Ee - B * Ff)) / 2, phi = Math.acos(Math.max(-1, Math.min(1, r))) / 3;
    return [q + 2 * p * Math.cos(phi), q + 2 * p * Math.cos(phi + 2 * PI / 3)];
  }
  /* the frame at each node of a shell block: the frames of the elements round it, averaged */
  function blockFrames(ex, b) {
    if (b.free) {   // a free block: every corner takes its element's frame (b.nodes runs four to an element)
      var EF = [], OF = [];
      for (var fe = 0; fe < b.ne; fe++) { var RF = F.frame4(F.elemX(ex.model, b.e0 + fe, 4)).R, fr = [[RF[0], RF[1], RF[2]], [RF[3], RF[4], RF[5]], [RF[6], RF[7], RF[8]]]; EF.push(RF); OF.push(fr, fr, fr, fr); }
      return { nodes: OF, elems: EF };
    }
    var model = ex.model, ni = b.dim[0], nj = b.dim[1], w = ni + 1, E = [], out = [], e, i, j;
    for (e = 0; e < b.ne; e++) E.push(F.frame4(F.elemX(model, b.e0 + e, 4)).R);
    for (j = 0; j <= nj; j++) for (i = 0; i <= ni; i++) {
      var s1 = [0, 0, 0], sn = [0, 0, 0];
      for (var dj = -1; dj <= 0; dj++) for (var di = -1; di <= 0; di++) {
        var ii = i + di, jj = j + dj;
        if (b.wrap) ii = (ii + ni) % ni; else if (ii < 0 || ii >= ni) continue;
        if (jj < 0 || jj >= nj) continue;
        var R = E[jj * ni + ii]; for (var k = 0; k < 3; k++) { s1[k] += R[k]; sn[k] += R[6 + k]; }
      }
      var n = unit3(sn), dp = s1[0] * n[0] + s1[1] * n[1] + s1[2] * n[2], e1 = unit3([s1[0] - dp * n[0], s1[1] - dp * n[1], s1[2] - dp * n[2]]);
      out[j * w + i] = [e1, [n[1] * e1[2] - n[2] * e1[1], n[2] * e1[0] - n[0] * e1[2], n[0] * e1[1] - n[1] * e1[0]], n];
    }
    return { nodes: out, elems: E };
  }
  function unit3(a) { var l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  /* which side of each shell block is its top or outer face: up for a flat level plate, else away from the middle of the model */
  function blockSides(ex, frames) {
    var X = ex.model.X, nn = X.length / 3, mid = [0, 0, 0], i;
    for (i = 0; i < nn; i++) for (var d = 0; d < 3; d++) mid[d] += X[3 * i + d] / nn;
    return ex.blocks.map(function (b, bi) {
      var E = frames[bi].elems, level = true, up = 0, away = 0;
      for (var e = 0; e < E.length; e++) {
        var R = E[e], c = F.frame4(F.elemX(ex.model, b.e0 + e, 4)).c;
        if (abs(R[8]) < 0.999) level = false;
        up += R[8]; away += R[6] * (c[0] - mid[0]) + R[7] * (c[1] - mid[1]) + R[8] * (c[2] - mid[2]);
      }
      return (level ? up : away) >= 0 ? 1 : -1;
    });
  }
  /* A colour field: the value of one stress result at the corners of every element (as res.vm has it), and its range.
     id: xx yy zz xy yz zx, or p1 and p3 for the largest and smallest principal stress. face, shells only: 1 top or outer, -1 bottom or inner, 0 the middle. */
  function fields(ex, cfg, res) {
    var shell = ex.kind === 'shell', model = ex.model, nen = shell ? 4 : 8, ne = model.conn.length / nen, nn = model.X.length / 3, cache = {}, frames = null, sides = null;
    function prep() { if (!frames) { frames = ex.blocks.map(function (b) { return blockFrames(ex, b); }); sides = blockSides(ex, frames); } }
    function value(s6, id) { var c = COMP.indexOf(id); if (c >= 0) return s6[c]; var p = principal(s6); return id === 'p1' ? p[0] : p[1]; }
    function get(id, face) {
      face = shell ? (face === -1 || face === 0 ? face : 1) : 0;
      var key = id + ':' + face; if (cache[key]) return cache[key];
      var v = new Float32Array(ne * nen), node = new Float32Array(nn), seen = new Uint8Array(nn), hi = -Infinity, lo = Infinity, hiAt = -1, loAt = -1, i;
      function take(n, x) { if (x > hi) { hi = x; hiAt = n; } if (x < lo) { lo = x; loAt = n; } if (!seen[n] || abs(x) > abs(node[n])) { node[n] = x; seen[n] = 1; } }
      if (shell) {
        prep();
        ex.blocks.forEach(function (b, bi) {
          var bv = res.rec.blocks[bi], t = cfg.mats[b.mat].t, ni = b.free ? 0 : b.dim[0], w = ni + 1, fr = frames[bi].nodes, at = new Float32Array(b.nodes.length), k, e;
          for (k = 0; k < b.nodes.length; k++) {
            var ls = shellStress(bv, k, t, face * sides[bi]), x;
            if (id === 'p1' || id === 'p3') { var cc = (ls[0] + ls[1]) / 2, rr = Math.hypot((ls[0] - ls[1]) / 2, ls[2]); x = id === 'p1' ? cc + rr : cc - rr; }   // in the plane of the surface
            else {
              var P = PAIR[COMP.indexOf(id)], a = P[0], c = P[1], e1 = fr[k][0], e2 = fr[k][1];
              x = ls[0] * e1[a] * e1[c] + ls[1] * e2[a] * e2[c] + ls[2] * (e1[a] * e2[c] + e2[a] * e1[c]);
            }
            at[k] = x; take(b.nodes[k], x);
          }
          if (b.free) { for (e = 0; e < 4 * b.ne; e++) v[b.e0 * 4 + e] = at[e]; return; }
          for (e = 0; e < b.ne; e++) { var ii = e % ni, jj = (e / ni) | 0, q = jj * w + ii, o = (b.e0 + e) * 4; v[o] = at[q]; v[o + 1] = at[q + 1]; v[o + 2] = at[q + w + 1]; v[o + 3] = at[q + w]; }
        });
      } else {
        for (i = 0; i < nn; i++) { var x6 = value(res.rec.nodal.subarray(i * 6, i * 6 + 6), id); node[i] = x6; take(i, x6); }
        for (i = 0; i < ne * 8; i++) v[i] = node[model.conn[i]];
      }
      return (cache[key] = { v: v, node: node, hi: hi, lo: lo, hiAt: hiAt, loAt: loAt, face: face });
    }
    /* why a component cannot arise in this model, or '' when it can: a shell has no stress across its own faces */
    function zero(id) {
      var c = COMP.indexOf(id); if (!shell || c < 0) return '';
      prep();
      var P = PAIR[c], a = P[0], b = P[1], flat = [true, true, true], none = true;
      frames.forEach(function (fr) {
        fr.elems.forEach(function (R) {
          var e1 = [R[0], R[1], R[2]], e2 = [R[3], R[4], R[5]];
          if (abs(e1[a] * e1[b]) + abs(e2[a] * e2[b]) + abs(e1[a] * e2[b] + e2[a] * e1[b]) > 1e-6) none = false;
          for (var d = 0; d < 3; d++) if (abs(R[6 + d]) < 0.999) flat[d] = false;
        });
      });
      if (!none) return '';
      var nm = (id.charAt(0) === id.charAt(1) ? 'σ' : 'τ') + id, ax = flat.indexOf(true), plane = ['y-z', 'z-x', 'x-y'][ax];
      if (ax < 0) return nm + ' is zero everywhere in this model: no wall has a direction along which it could carry it, and a thin wall carries no stress across its own faces.';
      return id.charAt(0) === id.charAt(1) ? nm + ' is zero here. The plate lies flat in the ' + plane + ' plane, and a thin plate carries no stress square to its faces (plane stress).'
        : nm + ' is zero here. The plate lies flat in the ' + plane + ' plane, and the stresses of a thin plate act along its faces (plane stress). The small shear across the thickness is not worked out.';
    }
    return { get: get, zero: zero };
  }

  /* o.T: temperatures to use as the load in place of the ones at rest (a state of a run in time, see heatLoad). */
  function run(ex, cfg, o) {
    var bc = conditions(ex, cfg), t0 = Date.now(), hd = heatLoad(ex, cfg, o), res;
    if (hd) { var th = H.load(ex.model, hd, bc.F); if (!th.ok) return th; sums(bc); bc.th = th; }
    res = F.solve(ex.model, bc.fix, bc.F);
    if (!res.ok) return res;
    res.ms = Date.now() - t0;
    return finish(ex, cfg, bc, res, null);
  }
  /* Everything that follows the solve: totals, stresses at the nodes, colours and the checks. bc: the conditions with every load in F. */
  function finish(ex, cfg, bc, res, cen) {
    res.nd = bc.nd; res.fix = bc.fix; res.F = bc.F; res.load = bc.total; res.gross = bc.gross;
    var nn = ex.model.X.length / 3, i, d, react = [0, 0, 0], mx = 0, at = -1;
    for (i = 0; i < nn; i++) { for (d = 0; d < 3; d++) react[d] += res.R[i * bc.nd + d]; var m = Math.hypot(res.U[i * bc.nd], res.U[i * bc.nd + 1], res.U[i * bc.nd + 2]); if (m > mx) { mx = m; at = i; } }
    if (ex.model.points) F.pointForces(ex.model, res.U).forEach(function (q) { if (q.f) for (d = 0; d < 3; d++) react[d] += q.f[d]; });   // springs to the ground carry load as supports do
    res.react = react; res.maxU = mx; res.maxUAt = at;
    if (bc.th) {   // a temperature load: what the free swelling alone would give is not stress, so it comes off the centre values
      var tc = bc.th.cen, tl = Infinity, th = -Infinity, T = bc.th.T;
      cen = cen || F.centres(ex.model, res.U);
      for (i = 0; i < cen.length; i++) cen[i] -= tc[i];
      for (i = 0; i < nn; i++) { if (T[i] < tl) tl = T[i]; if (T[i] > th) th = T[i]; }
      res.th = { T: T, t0: bc.th.t0, lo: tl, hi: th, even: bc.th.even, given: bc.th.given, ms: bc.th.ms };
    }
    if (F.nSolids(ex.model)) cen = cen || F.centres(ex.model, res.U);
    var rec = recover(ex, res.U, cen); res.rec = rec;
    /* von Mises stress at the corners of every element, for colouring: 4 per shell element, 8 per brick */
    var nen = ex.kind === 'shell' ? 4 : 8, ne = ex.model.conn.length / nen, vm = new Float32Array(ne * nen), top = 0, topAt = -1, topE = cfg.mats[0].E;
    if (ex.kind === 'shell') {
      ex.blocks.forEach(function (b, bi) {
        var v = rec.blocks[bi], t = cfg.mats[b.mat].t, ni = b.free ? 0 : b.dim[0], w = ni + 1, nodeVm = new Float32Array(b.nodes.length), k, e;
        for (k = 0; k < b.nodes.length; k++) { var a = shellStress(v, k, t, 1), c = shellStress(v, k, t, -1); nodeVm[k] = Math.max(F.vonMises2(a[0], a[1], a[2]), F.vonMises2(c[0], c[1], c[2])); if (nodeVm[k] > top) { top = nodeVm[k]; topAt = b.nodes[k]; topE = cfg.mats[b.mat].E; } }
        if (b.free) { for (e = 0; e < 4 * b.ne; e++) vm[b.e0 * 4 + e] = nodeVm[e]; return; }
        for (e = 0; e < b.ne; e++) { var ii = e % ni, jj = (e / ni) | 0, q = jj * w + ii, o = (b.e0 + e) * 4; vm[o] = nodeVm[q]; vm[o + 1] = nodeVm[q + 1]; vm[o + 2] = nodeVm[q + w + 1]; vm[o + 3] = nodeVm[q + w]; }
      });
    } else {
      var nv = new Float32Array(nn);
      for (i = 0; i < nn; i++) { nv[i] = F.vonMises3(rec.nodal.subarray(i * 6, i * 6 + 6)); if (nv[i] > top) { top = nv[i]; topAt = i; } }
      for (i = 0; i < ne * 8; i++) vm[i] = nv[ex.model.conn[i]];
    }
    if (F.nSolids(ex.model)) {   // the solid cells beside the shells: their stresses at the nodes, and their share in the largest stress
      res.solid6 = solidNodes(ex, cen);
      for (i = 0; i < nn; i++) if (res.solid6[6 * i] === res.solid6[6 * i]) { var sv6 = F.vonMises3(res.solid6.subarray(6 * i, 6 * i + 6)); if (sv6 > top) { top = sv6; topAt = i; topE = 0; } }
      if (!topE) { var sc = ex.model.solids, q = Array.prototype.indexOf.call(sc.conn, topAt) >> 3; topE = sc.mat[sc.emat ? sc.emat[q] : 0].E; }
    }
    res.vm = vm; res.maxVm = top; res.maxVmAt = topAt; res.maxVmE = topE;   // and the stiffness of the material it is in
    if (topAt >= 0 && ex.kind === 'shell') res.maxVmSharp = ex.blocks.concat(ex.solidBlocks || []).some(function (b) { return b.sharp && Array.prototype.indexOf.call(b.sharp === true ? b.nodes : b.sharp, topAt) >= 0; });   // at or next to a sharp corner of the mesh: on a node of an element that runs out to one
    res.field = fields(ex, cfg, res);
    if (F.hasParts(ex.model)) res.parts = { lines: F.lineForces(ex.model, res.U), points: F.pointForces(ex.model, res.U), joint: ex.joint ? F.jointForces(ex.model, res.U, ex.joint) : null };
    var pick = {
      shell: function (bi, node, what, side) { var b = ex.blocks[bi], s = shellStress(rec.blocks[bi], blockIndex(b, node), cfg.mats[b.mat].t, side); return what === 'sx' ? s[0] : what === 'sy' ? s[1] : s[2]; },
      solid: function (node, comp) { return rec.nodal[node * 6 + comp]; },
      nearIndex: function (list, axis, val) { var best = 0; for (var k = 1; k < list.length; k++) if (abs(ex.model.X[3 * list[k] + axis] - val) < abs(ex.model.X[3 * list[best] + axis] - val)) best = k; return best; }
    };
    res.checks = ex.checks && !bc.plain && !bc.th ? ex.checks(cfg, res, pick) : [];   // a state from a run in time has no textbook value
    res.checks.forEach(function (c) { c.diff = c.ref ? (c.fe - c.ref) / abs(c.ref) : 0; });
    return res;
  }
  /* The result for the movements U at one instant of a run in time, on the resting result `base` of the same model:
     stresses and all. The supports' forces are what the structure passes to them at that instant, less the share lf (1 when left out)
     of the load that sits on the held points themselves; what the moving mass adds is left out. */
  function state(ex, cfg, base, U, lf) {
    var res = {}, k, KU = F.internal(ex.model, U), R = new Float64Array(KU.length), f = lf === undefined ? 1 : lf;
    for (k in base) res[k] = base[k];
    for (k = 0; k < R.length; k++) if (base.fix[k]) R[k] = KU[k] - f * base.F[k];
    res.U = U; res.R = R;
    return finish(ex, cfg, { nd: base.nd, fix: base.fix, F: base.F, total: base.load, gross: base.gross, plain: true }, res, null);
  }
  function runModes(ex, cfg, want) {
    var bc = conditions(ex, cfg), t0 = Date.now(), res = F.modes(ex.model, bc.fix, want || 10);
    if (!res.ok) return res;
    res.ms = Date.now() - t0; res.nd = bc.nd;
    res.refs = ex.modeChecks ? ex.modeChecks(cfg) : null;
    return res;
  }
  /* ---------- the same work on a second thread (bg: FEMBG, see bg.js) ----------
     The loads and supports are put together here, the solve runs in the worker, and what follows the solve runs here again,
     so the numbers are the same code as run() and runModes(). The arrays go across without a copy. The model's own arrays
     are sent only when they have changed or the worker is a new one. Both return { stop() }, or null when there is no worker
     (then use run / modesSteps). done(err, res): err.nostart means the worker could not start. */
  var sent = { gen: -1, sig: '' };
  function modelFor(ex, cfg, gen) {
    var m = ex.model; m.mat = cfg.mats;
    if (ex.sync) ex.sync(cfg);
    var sig = F.signature(m);
    if (sent.gen === gen && sent.sig === sig) return null;
    sent = { gen: gen, sig: sig };
    return { kind: m.kind, X: m.X, conn: m.conn, emat: m.emat, lines: m.lines, points: m.points, solids: m.solids };
  }
  function runBg(ex, cfg, bg, done, prog, o) {
    var bc = null;
    return bg.run(function (gen) {
      bc = conditions(ex, cfg, true);
      var hd = heatLoad(ex, cfg, o);   // the temperatures are worked out in the worker too, before the solve
      return { m: { kind: 'solveS', model: modelFor(ex, cfg, gen), mat: cfg.mats, kd: ex.model.kd, fix: bc.fix, F: bc.F, g: cfg.g ? GRAV : null, heat: hd }, tr: [bc.fix.buffer, bc.F.buffer] };
    }, function (err, r, x) {
      if (err) { sent.gen = -1; done(err); return; }
      var res = r.res;
      if (!res.ok) { done(null, res, x); return; }
      try { bc.fix = r.fix; bc.F = r.F; sums(bc); if (r.th) bc.th = r.th; res = finish(ex, cfg, bc, res, r.cen); } catch (x) { done({ error: String((x && x.message) || x), thrown: x }); return; }
      done(null, res, x);
    }, prog);
  }

  /* ---------- heat (heat.js) ----------
     cfg.heat: { on (1: Solve uses the temperatures as a load), t0 (the temperature of the whole structure before anything heats or cools it, C),
       tref (the temperature at which it is free of stress, C), k (W/m K), c (J/kg K), al (expansion per degree), q (heat made inside, W/m3),
       bc: { region name: { k: 'T', v (C) } | { k: 'q', v (W in all, spread evenly; plus goes in) } | { k: 'h', v (film coefficient, W/m2 K), ta (fluid, C) } } }
     The density is the one of the materials. A shell is taken as one temperature through its thickness; its faces cool on one side. */
  var HEATK = { T: 'Temperature', q: 'Heat flow', h: 'Fluid' };
  function heatDefaults(ex) {
    var E = ex.mats[0].E, m = ex.heat || (E > 150e9 ? [45, 480, 12e-6] : E > 50e9 ? [160, 900, 23e-6] : [1.7, 880, 10e-6]);   // the example's own values, else steel, aluminium, concrete
    return { on: 0, t0: 20, tref: 20, k: m[0], c: m[1], al: m[2], q: 0, bc: {} };
  }
  function heatOf(ex, cfg) { return cfg.heat || (cfg.heat = heatDefaults(ex)); }
  /* The heat side of the model as heat.js takes it, and what was set: nT held parts, nQ heat flows, nH cooled parts, qsum (W put on as heat flows). */
  function heatBC(ex, cfg) {
    var Hc = heatOf(ex, cfg), model = ex.model, shell = ex.kind === 'shell', X = model.X, c = model.conn, nn = X.length / 3, i, k;
    var mats = [], fix = new Uint8Array(nn), Td = new Float64Array(nn), pn = [], pv = [], out = { nT: 0, nQ: 0, nH: 0, qsum: 0 }, nodeT = null;
    cfg.mats.forEach(function (m) { mats.push(Hc.k, m.rho * Hc.c, shell ? m.t : 1, Hc.q); });
    function thick(n) {
      if (!nodeT) { nodeT = new Float64Array(nn); for (var e = 0; e < c.length / 4; e++) { var t = cfg.mats[model.emat ? model.emat[e] : 0].t; for (var j = 0; j < 4; j++) if (t > nodeT[c[4 * e + j]]) nodeT[c[4 * e + j]] = t; } }
      return nodeT[n];
    }
    ex.regions.forEach(function (r) {
      var b = Hc.bc[r.name]; if (!b || !HEATK[b.k]) return;
      if (b.k === 'T') { out.nT++; r.nodes.forEach(function (n) { fix[n] = 1; Td[n] = b.v; }); return; }
      var h = b.k === 'h' ? b.v : 0, g = b.k === 'h' ? b.v * b.ta : b.v / r.size;
      if (b.k === 'h') { if (!(h > 0)) return; out.nH++; } else { if (!b.v) return; out.nQ++; out.qsum += b.v; }
      if (r.segs) for (i = 0; i < r.segs.length; i += 2) { var a = r.segs[i], d = r.segs[i + 1]; pn.push(a, d, 0, 0); pv.push(2, h, g, b.k === 'h' ? (thick(a) + thick(d)) / 2 : 1); }   // a heat flow on an edge is given per length already
      else if (r.elems) r.elems.forEach(function (e) { pn.push(c[4 * e], c[4 * e + 1], c[4 * e + 2], c[4 * e + 3]); pv.push(4, h, g, 1); });
      else if (r.faces) r.faces.forEach(function (q) { var fc = F.FACE[q[1]]; for (k = 0; k < 4; k++) pn.push(c[8 * q[0] + fc[k]]); pv.push(4, h, g, 1); });
    });
    out.hc = { mats: Float64Array.from(mats), fix: fix, Td: Td, pn: Uint32Array.from(pn), pv: Float64Array.from(pv) };
    out.none = !out.nT && !out.nH && !out.nQ && !Hc.q;
    return out;
  }
  /* What Solve needs to put the temperatures on as a load, or null when they are not used. o.T: temperatures given by the caller.
     With nothing heating or cooling it, the whole structure sits at t0. */
  function heatLoad(ex, cfg, o) {
    var Hc = cfg.heat, T = o && o.T;
    if (!T && !(Hc && Hc.on)) return null;
    Hc = heatOf(ex, cfg);
    var d = { t0: Hc.tref, alpha: cfg.mats.map(function () { return Hc.al; }) };
    if (T) d.T = Float64Array.from(T);
    else { var b = heatBC(ex, cfg); if (b.none) d.even = Hc.t0; else d.hc = b.hc; }
    return d;
  }
  /* Everything that follows the heat solve: the range, where the heat goes in and out, and the largest flow. */
  function heatFinish(ex, cfg, b, res) {
    var nn = ex.model.X.length / 3, T = res.T, i, lo = Infinity, hi = -Infinity, loAt = -1, hiAt = -1, qin = 0, qout = 0, vol = 0, top = 0, topAt = -1, Hc = heatOf(ex, cfg), fl = res.flux;
    for (i = 0; i < nn; i++) { if (T[i] < lo) { lo = T[i]; loAt = i; } if (T[i] > hi) { hi = T[i]; hiAt = i; } if (b.hc.fix[i]) { if (res.R[i] > 0) qin += res.R[i]; else qout -= res.R[i]; } }
    for (i = 0; i < nn; i++) vol += res.cap[i] / b.hc.mats[1];   // every material has the same heat per volume and degree only when the densities agree
    if (cfg.mats.some(function (m) { return m.rho !== cfg.mats[0].rho; })) { vol = 0; }
    for (i = 0; i < fl.length; i += 3) { var m = Math.hypot(fl[i], fl[i + 1], fl[i + 2]); if (m > top) { top = m; topAt = i / 3; } }
    res.heat = true; res.lo = lo; res.hi = hi; res.loAt = loAt; res.hiAt = hiAt; res.qin = qin; res.qout = qout; res.qflow = b.qsum; res.qgen = Hc.q * vol;
    res.film = qin - qout + b.qsum + res.qgen;   // at rest what goes in comes out: the rest leaves to the fluids (minus: the fluids bring it in)
    res.nT = b.nT; res.nQ = b.nQ; res.nH = b.nH; res.maxFlux = top; res.maxFluxAt = topAt; res.fix = b.hc.fix;
    return res;
  }
  /* the temperatures at rest, on the screen's own thread */
  function heatRun(ex, cfg) {
    var b = heatBC(ex, cfg); ex.model.mat = cfg.mats;
    var res = H.steady(ex.model, b.hc);
    return res.ok ? heatFinish(ex, cfg, b, res) : res;
  }
  /* the same on the second thread */
  function heatBg(ex, cfg, bg, done, prog) {
    var b = null;
    return bg.run(function (gen) {
      b = heatBC(ex, cfg);
      return { m: { kind: 'heatS', model: modelFor(ex, cfg, gen), mat: cfg.mats, kd: ex.model.kd, hc: b.hc } };
    }, function (err, r, x) {
      if (err) { sent.gen = -1; done(err); return; }
      var res = r.res;
      if (!res.ok) { done(null, res, x); return; }
      try { res = heatFinish(ex, cfg, b, res); } catch (x2) { done({ error: String((x2 && x2.message) || x2), thrown: x2 }); return; }
      done(null, res, x);
    }, prog);
  }
  /* What a run in time starts from. opt: { len, steps, theta, probes }; the whole structure starts at t0. */
  function heatTimeOpts(ex, cfg, opt) { var o = { T0: heatOf(ex, cfg).t0 }, k; for (k in opt) o[k] = opt[k]; return o; }
  /* the plan of such a run: how fast the structure settles, and the steps (see plan in heat.js) */
  function heatPlan(ex, cfg, opt) { var b = heatBC(ex, cfg); ex.model.mat = cfg.mats; var p = H.plan(ex.model, b.hc, opt); if (p.ok) p.none = b.none; return p; }
  function heatTime(ex, cfg, opt) { var b = heatBC(ex, cfg); ex.model.mat = cfg.mats; return H.run(ex.model, b.hc, heatTimeOpts(ex, cfg, opt)); }
  /* The run in time on the second thread (see stream in heat.js): prog(message) brings the plan, the kept states and the progress, done(err, closing message). */
  function heatTimeBg(ex, cfg, opt, bg, done, prog) {
    return bg.run(function (gen) {
      return { m: { kind: 'heatTimeS', model: modelFor(ex, cfg, gen), mat: cfg.mats, kd: ex.model.kd, hc: heatBC(ex, cfg).hc, opt: heatTimeOpts(ex, cfg, opt) } };
    }, function (err, r, x) {
      if (err) { sent.gen = -1; done(err); return; }
      done(null, r, x);
    }, prog);
  }
  /* The response in time on the second thread, from the resting result `base` (see m3sStream in dyn.js). opt: { how, p, len, zeta }.
     prog(message) brings the kept states and the progress as they come; done(err, closing message). */
  function timeBg(ex, cfg, base, opt, bg, done, prog) {
    return bg.run(function (gen) {
      var fix = base.fix.slice(), Fv = base.F.slice(), o = { U: base.U.slice() }, k;   // copies go across: the resting result keeps its own
      for (k in opt) o[k] = opt[k];
      return { m: { kind: 'timeS', model: modelFor(ex, cfg, gen), mat: cfg.mats, kd: ex.model.kd, fix: fix, F: Fv, opt: o }, tr: [fix.buffer, Fv.buffer, o.U.buffer] };
    }, function (err, r, x) {
      if (err) { sent.gen = -1; done(err); return; }
      done(null, r, x);
    }, prog);
  }
  function modesBg(ex, cfg, want, bg, done, prog) {
    var nd = 0;
    return bg.run(function (gen) {
      var bc = conditions(ex, cfg, true); nd = bc.nd;
      return { m: { kind: 'modesS', model: modelFor(ex, cfg, gen), mat: cfg.mats, kd: ex.model.kd, fix: bc.fix, want: want || 10 }, tr: [bc.fix.buffer] };
    }, function (err, r, x) {
      if (err) { sent.gen = -1; done(err); return; }
      var res = r.res;
      if (!res.ok) { done(null, res, x); return; }
      try {
        res.modes.forEach(function (q, j) { q.shape = res.shapes.subarray(j * r.nt, (j + 1) * r.nt); });
        res.nd = nd; res.refs = ex.modeChecks ? ex.modeChecks(cfg) : null;
      } catch (x) { done({ error: String((x && x.message) || x), thrown: x }); return; }
      done(null, res, x);
    }, prog);
  }
  /* The same in steps, for a screen that wants to stay alive: begin, then round() until it returns true, then end(). */
  function modesSteps(ex, cfg, want) {
    var bc = conditions(ex, cfg), st = F.modesBegin(ex.model, bc.fix, want || 10);
    if (!st.ok) return st;
    return { ok: true, st: st, round: function () { return F.modesRound(st); }, end: function () { var r = F.modesEnd(st); r.nd = bc.nd; r.refs = ex.modeChecks ? ex.modeChecks(cfg) : null; return r; } };
  }

  return { heatDefaults: heatDefaults, heatOf: heatOf, heatBC: heatBC, heatRun: heatRun, heatBg: heatBg, heatTime: heatTime, heatPlan: heatPlan, heatTimeBg: heatTimeBg, HEATK: HEATK,
    LIST: LIST, build: build, defaults: defaults, naca4: naca4, BLADE: BLADE, TOWER: TOWER, ROTOR: ROTOR, conditions: conditions, run: run, state: state, runBg: runBg, timeBg: timeBg, modesBg: modesBg, principal: principal, runModes: runModes, modesSteps: modesSteps, recover: recover, spread: spread, outside: outside, graded: graded, supportOf: supportOf, Mesh: Mesh, pickList: pickList, pickEnt: pickEnt, pickDir: pickDir, pickForce: pickForce, nearestNode: nearestNode, pickNodes: pickNodes, PSUP: PSUP, windOn: windOn };
})(typeof FEMS !== 'undefined' ? FEMS : require('./core3s.js'), typeof FEMHeat !== 'undefined' ? FEMHeat : require('./heat.js'));
if (typeof module !== 'undefined' && module.exports) module.exports = FEMSX;
