/* FEM Sketch shells and solids: the example structures. Each builder returns a mesh in structured blocks, named places to tap
   (edges and faces), the supports and loads it starts with, and the textbook answers to compare with. No DOM. Units inside: m, N, Pa, kg. */
var FEMSX = (function (F, H) {
  'use strict';
  var PI = Math.PI, sqrt = Math.sqrt, abs = Math.abs;
  var UX = 1, UY = 2, UZ = 4, RX = 8, RY = 16, RZ = 32, ALL = 63, PIN = 7;
  var STEEL = { E: 210e9, nu: 0.3, rho: 7850 };
  var QUAD = typeof process === 'undefined' || !process.env || process.env.FEMS_LINEAR !== '1';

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
      if (!ok(a) || !ok(b)) continue;
      var key = a < b ? a + '_' + b : b + '_' + a; if (seen.has(key)) continue; seen.add(key);
      segs.push(a, b); set.add(a); set.add(b); len += Math.hypot(X[3 * a] - X[3 * b], X[3 * a + 1] - X[3 * b + 1], X[3 * a + 2] - X[3 * b + 2]);
    }
    var r = { name: name, type: 'edge', nodes: Array.from(set), segs: segs, size: len, sup: [], loads: [] };
    if (extra) for (var q in extra) r[q] = extra[q];
    return r;
  }
  /* A surface of a shell model: whole sheets. up: +1 if a positive pressure should push along the elements' normal, -1 against it. */
  function surface(model, name, blocks, up, extra) {
    var elems = [], set = new Set(), area = 0, i, k;
    blocks.forEach(function (b) { for (i = 0; i < b.ne; i++) { var e = b.e0 + i; elems.push(e); for (k = 0; k < 4; k++) set.add(model.conn[4 * e + k]); area += F.shellK(F.elemX(model, e, 4), 1, 0, 1, 0).area; } });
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
  function add(id, title, kind, sub, build) { LIST.push({ id: id, title: title, kind: kind, sub: sub, build: build }); }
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

  /* 9. A shape of the user's own, from Add 3D: a box, a cylinder, a sphere or an ellipsoid. x runs across, y into the picture, z up; sizes are full widths in m.
     A cylinder stands on the Z axis: x is its diameter and z its height. */
  var OWN = { k: 'box', x: 1, y: 0.25, z: 0.25 }, OWN_MIN = 0.01, OWN_MAX = 100, OWN_SLIM = { box: 20, cylinder: 10, sphere: 1, ellipsoid: 5 };
  /* the shape as it can be built, or null: every size between 10 mm and 100 m, the longest no more than 20 times the shortest for a box, 10 for a cylinder, 5 for an ellipsoid */
  function ownShape(p) {
    if (!p || !Object.prototype.hasOwnProperty.call(OWN_SLIM, p.k)) return null;
    var round = p.k === 'sphere' || p.k === 'cylinder', x = +p.x, y = round ? x : +p.y, z = p.k === 'sphere' ? x : +p.z, lo = Math.min(x, y, z), hi = Math.max(x, y, z);
    if (!(lo >= OWN_MIN) || !(hi <= OWN_MAX) || hi > OWN_SLIM[p.k] * lo * (1 + 1e-9)) return null;
    return { k: p.k, x: x, y: y, z: z };
  }
  function setShape(p) { var q = ownShape(p); if (q) OWN = q; return !!q; }
  function shape() { return { k: OWN.k, x: OWN.x, y: OWN.y, z: OWN.z }; }
  function metres(v) { return String(+v.toPrecision(3)); }
  function ownBox(level, mats) {
    var d = [OWN.x, OWN.y, OWN.z], h = Math.cbrt(d[0] * d[1] * d[2] / [150, 700, 2000][level]), least = 2, M = new Mesh('solid');
    var n = d.map(function (v) { return Math.max(least, Math.min(40, Math.round(v / h))); }), a = d[0] / 2, b = d[1] / 2, c = d[2] / 2;
    M.brick('Block', lin(n[0]), lin(n[1]), lin(n[2]), function (s, r, t) { return [d[0] * (s - 0.5), d[1] * (r - 0.5), d[2] * (t - 0.5)]; }, 0);
    var model = M.done(mats), skin = outside(model), slide = function (m) { return { k: 'sym', label: 'Symmetry (sliding)', m: m }; };
    var regions = [
      sface(model, skin, 'Left end', function (x) { return near(x, -a); }, { sup: [S_FIX, slide(UX)], loads: ['p', 'f'], n: [-1, 0, 0] }),
      sface(model, skin, 'Right end', function (x) { return near(x, a); }, { sup: [S_FIX, slide(UX)], loads: ['f', 'p'], n: [1, 0, 0] }),
      sface(model, skin, 'Top', function (x, y, z) { return near(z, c); }, { sup: [S_FIX, slide(UZ)], loads: ['f', 'p'], n: [0, 0, 1] }),
      sface(model, skin, 'Bottom', function (x, y, z) { return near(z, -c); }, { sup: [S_FIX, slide(UZ)], loads: ['p', 'f'], n: [0, 0, -1] }),
      sface(model, skin, 'Front', function (x, y) { return near(y, -b); }, { sup: [S_FIX, slide(UY)], loads: ['p', 'f'], n: [0, -1, 0] }),
      sface(model, skin, 'Back', function (x, y) { return near(y, b); }, { sup: [S_FIX, slide(UY)], loads: ['p', 'f'], n: [0, 1, 0] })];
    // held at one end of its longest side and pushed sideways at the other: along X, else up Z, else along Y
    var ax = d[0] >= d[2] && d[0] >= d[1] ? 0 : d[2] >= d[1] ? 2 : 1, L = d[ax], dep = ax === 2 ? d[0] : d[2], wid = ax === 1 ? d[0] : d[1];
    var held = ['Left end', 'Front', 'Bottom'][ax], pushed = ['Right end', 'Back', 'Top'][ax], dir = ax === 2 ? [1, 0, 0] : [0, 0, -1], half = [a, b, c];
    var at = function (i, v) { var q = [0, 0, 0]; q[i] = v; return nearest(model, q[0], q[1], q[2]); };
    var tip = at(ax, half[ax]), mid = ax === 2 ? at(0, -a) : at(2, c);
    return { model: model, blocks: M.blocks, regions: regions, hold: [], mats: mats, skin: skin,
      sub: 'Box ' + metres(d[0]) + ' x ' + metres(d[1]) + ' x ' + metres(d[2]) + ' m',
      def: { sup: (function () { var o = {}; o[held] = 'fix'; return o; })(), loads: [{ r: pushed, k: 'f', v: 10e3, d: dir }], g: 0 },
      text: 'Your box, held at one end of its longest side and pushed sideways at the other. For a bar, at least three times longer than it is deep and no more than twice as wide as deep, beam theory with shear is shown beside the result.',
      checks: function (cfg, res, pick) {
        var out = [], m = cfg.mats[0], f = load(cfg, pushed, 'f');
        if (L < 3 * dep || wid > 2 * dep || !f || !onlyLoads(cfg, [pushed + ':f']) || f.d[0] !== dir[0] || f.d[1] !== dir[1] || f.d[2] !== dir[2]) return out;
        for (var q in cfg.sup) if ((cfg.sup[q] || 'free') !== (q === held ? 'fix' : 'free')) return out;
        if ((cfg.sup[held] || 'free') !== 'fix') return out;
        var I = wid * dep * dep * dep / 12, G = m.E / (2 * (1 + m.nu)), kap = 10 * (1 + m.nu) / (12 + 11 * m.nu), P = f.v;
        out.push({ label: ax === 2 ? 'Sway of the top' : 'Drop of the free end', fe: ax === 2 ? res.U[tip * 3] : -res.U[tip * 3 + 2], ref: P * L * L * L / (3 * m.E * I) + P * L / (kap * G * wid * dep), unit: 'mm' });
        var arm = L / 2 - model.X[mid * 3 + ax];   // from the node the stress is read at to the pushed face
        out.push({ label: 'Bending stress at mid-length', fe: abs(pick.solid(mid, ax)), ref: abs(P) * arm * (dep / 2) / I, unit: 'MPa' });
        return out;
      } };
  }
  /* A ball in seven blocks: a cube in the middle and one block behind each of its faces, pushed out to the round surface.
     All seven take their steps from one table and their points from one formula, so the nodes they share come out the same to the last digit. */
  var BALL_CORE = 0.45;
  function count(n) { var a = []; for (var i = 0; i <= n; i++) a.push(i); return a; }
  /* m steps from -1 to 1 that turn through equal angles, mirrored exactly about the middle */
  function turns(m) {
    var T = [], i;
    for (i = 0; i <= m; i++) T.push(i === 0 ? -1 : i === m ? 1 : 2 * i === m ? 0 : 2 * i < m ? Math.tan((2 * i / m - 1) * PI / 4) : 0);
    for (i = 0; i <= m; i++) if (2 * i > m && i < m) T[i] = -T[m - i];
    return T;
  }
  /* A cylinder in five blocks: a square bar along the axis and one block behind each of its four sides, pushed out to the round wall.
     The cross-section gets coarser for a long cylinder, so that the bricks stay within the count for the level without growing much longer than wide. */
  function ownCyl(level, mats) {
    var R = OWN.x / 2, hz = OWN.z / 2, slim = OWN.z / OWN.x, room = [300, 800, 2000][level], m, cap;
    for (m = [4, 6, 8][level]; ; m -= 2) { cap = Math.floor(room / (3 * m * m)); if (m === 4 || Math.ceil(slim * m / 2) <= cap) break; }
    var nr = m / 2, nz = Math.max(2, Math.min(cap, Math.round(slim * 2 * m / 1.5))), T = turns(m), ix = count(m), ir = count(nr), iz = count(nz), M = new Mesh('solid');
    function pt(qx, qy, t, k) { var s = t === 0 ? BALL_CORE : (1 - t) * BALL_CORE + t / sqrt(qx * qx + qy * qy); return [R * s * qx, R * s * qy, hz * (2 * k / nz - 1)]; }
    M.brick('Core', ix, ix, iz, function (a, b, k) { return pt(T[a], T[b], 0, k); }, 0);
    M.brick('Right block', ix, iz, ir, function (a, k, c) { return pt(1, T[a], c / nr, k); }, 0);
    M.brick('Left block', iz, ix, ir, function (k, a, c) { return pt(-1, T[a], c / nr, k); }, 0);
    M.brick('Back block', iz, ix, ir, function (k, a, c) { return pt(T[a], 1, c / nr, k); }, 0);
    M.brick('Front block', ix, iz, ir, function (a, k, c) { return pt(T[a], -1, c / nr, k); }, 0);
    var model = M.done(mats), skin = outside(model), slide = { k: 'sym', label: 'Symmetry (sliding)', m: UZ };
    var regions = [
      sface(model, skin, 'Top', function (x, y, z) { return near(z, hz); }, { sup: [S_FIX, slide], loads: ['f', 'p'], n: [0, 0, 1] }),
      sface(model, skin, 'Bottom', function (x, y, z) { return near(z, -hz); }, { sup: [S_FIX, slide], loads: ['p', 'f'], n: [0, 0, -1] }),
      sface(model, skin, 'Side', function (x, y) { return near(sqrt(x * x + y * y), R); }, { sup: [S_FIX], loads: ['p', 'f'] })];
    var L = OWN.z, D = OWN.x, tip = nearest(model, 0, 0, hz), mid = nearest(model, -R, 0, 0);
    return { model: model, blocks: M.blocks, regions: regions, hold: [], mats: mats, skin: skin,
      sub: 'Cylinder ' + metres(D) + ' m across, ' + metres(L) + ' m high',
      def: { sup: { Bottom: 'fix' }, loads: [{ r: 'Top', k: 'f', v: 10e3, d: [1, 0, 0] }], g: 0 },
      text: 'Your cylinder stands on the Z axis, held at the bottom and pushed sideways at the top. The round wall is made of flat pieces, so the mesh is a little smaller than the true cylinder. For a post at least three times higher than it is wide, beam theory with shear is shown beside the result.',
      checks: function (cfg, res, pick) {
        var out = [], mt = cfg.mats[0], f = load(cfg, 'Top', 'f');
        if (L < 3 * D || !f || !onlyLoads(cfg, ['Top:f']) || f.d[0] !== 1 || f.d[1] !== 0 || f.d[2] !== 0) return out;
        for (var q in cfg.sup) if ((cfg.sup[q] || 'free') !== (q === 'Bottom' ? 'fix' : 'free')) return out;
        if ((cfg.sup.Bottom || 'free') !== 'fix') return out;
        var I = PI * D * D * D * D / 64, A = PI * D * D / 4, G = mt.E / (2 * (1 + mt.nu)), kap = 6 * (1 + mt.nu) / (7 + 6 * mt.nu), P = f.v;
        out.push({ label: 'Sway of the top', fe: res.U[tip * 3], ref: P * L * L * L / (3 * mt.E * I) + P * L / (kap * G * A), unit: 'mm' });
        out.push({ label: 'Bending stress at mid-height', fe: abs(pick.solid(mid, 2)), ref: abs(P) * (hz - model.X[mid * 3 + 2]) * R / I, unit: 'MPa' });
        return out;
      } };
  }
  function ownBall(level, mats) {
    var m = [4, 6, 8][level], nr = [2, 3, 4][level], hx = OWN.x / 2, hy = OWN.y / 2, hz = OWN.z / 2, T = turns(m), ix = count(m), ir = count(nr), M = new Mesh('solid');
    function pt(qx, qy, qz, t) { var s = t === 0 ? BALL_CORE : (1 - t) * BALL_CORE + t / sqrt(qx * qx + qy * qy + qz * qz); return [hx * s * qx, hy * s * qy, hz * s * qz]; }
    M.brick('Core', ix, ix, ix, function (a, b, c) { return pt(T[a], T[b], T[c], 0); }, 0);
    var sides = [
      ['Top', function (a, b, t) { return pt(T[a], T[b], 1, t); }], ['Bottom', function (a, b, t) { return pt(T[b], T[a], -1, t); }],
      ['Right', function (a, b, t) { return pt(1, T[a], T[b], t); }], ['Left', function (a, b, t) { return pt(-1, T[b], T[a], t); }],
      ['Back', function (a, b, t) { return pt(T[b], 1, T[a], t); }], ['Front', function (a, b, t) { return pt(T[a], -1, T[b], t); }]];
    sides.forEach(function (sd) { M.brick(sd[0] + ' block', ix, ix, ir, function (a, b, c) { return sd[1](a, b, c / nr); }, 0); });
    var model = M.done(mats), skin = outside(model);
    function patch(name, ax, sg) {
      return sface(model, skin, name, function (x, y, z) { var u = [x / hx, y / hy, z / hz]; return sg * u[ax] >= Math.max(abs(u[0]), abs(u[1]), abs(u[2])) - 1e-9; }, { sup: [S_FIX], loads: ['f', 'p'] });
    }
    var regions = [patch('Top', 2, 1), patch('Bottom', 2, -1), patch('Left', 0, -1), patch('Right', 0, 1), patch('Front', 1, -1), patch('Back', 1, 1)];
    var ball = OWN.k === 'sphere';
    return { model: model, blocks: M.blocks, regions: regions, hold: [], mats: mats, skin: skin,
      sub: ball ? 'Sphere ' + metres(OWN.x) + ' m across' : 'Ellipsoid ' + metres(OWN.x) + ' x ' + metres(OWN.y) + ' x ' + metres(OWN.z) + ' m',
      def: { sup: { Bottom: 'fix' }, loads: [{ r: 'Top', k: 'f', v: 10e3, d: [0, 0, -1] }], g: 0 },
      text: 'The surface is split into six patches to hold and to load. The edge of a held patch shows a sharp stress peak that is not real, because the hold stops abruptly there, so read the stress away from that edge. There is no textbook answer for this loading.',
      checks: function () { return []; } };
  }
  add('own', 'My shape', 'solid', 'A box, a cylinder, a sphere or an ellipsoid with your own sizes', function (level) {
    var mats = [Object.assign({ name: 'Steel' }, STEEL)];
    return OWN.k === 'box' ? ownBox(level, mats) : OWN.k === 'cylinder' ? ownCyl(level, mats) : ownBall(level, mats);
  });

  /* ---------- running an example ---------- */
  function build(id, level) {
    var it = LIST.filter(function (x) { return x.id === id; })[0]; if (!it) return null;
    var ex = it.build(level === undefined ? 1 : level); ex.id = id; ex.title = it.title; ex.kind = it.kind; ex.sub = ex.sub || it.sub; ex.level = level === undefined ? 1 : level;
    ex.byName = {}; ex.regions.forEach(function (r, i) { r.index = i; ex.byName[r.name] = r; });
    return ex;
  }
  /* A fresh copy of the settings an example starts with. */
  function defaults(ex) {
    return { sup: Object.assign({}, ex.def.sup), loads: ex.def.loads.map(function (l) { var c = Object.assign({}, l); if (l.d) c.d = l.d.slice(); return c; }), g: ex.def.g, mats: ex.mats.map(function (m) { return Object.assign({}, m); }) };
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
        if (!seen.has(key)) { seen.add(key); edges.push(Math.min(a, b), Math.max(a, b)); }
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
  function recover(ex, U, cen) {
    if (!cen) cen = F.centres(ex.model, U);
    var shell = ex.kind === 'shell', nn = ex.model.X.length / 3, per = [], sum = shell ? null : new Float64Array(nn * 6), cnt = shell ? null : new Float64Array(nn);
    ex.blocks.forEach(function (b) {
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
          var bv = res.rec.blocks[bi], t = cfg.mats[b.mat].t, ni = b.dim[0], w = ni + 1, fr = frames[bi].nodes, at = new Float32Array(b.nodes.length), k, e;
          for (k = 0; k < b.nodes.length; k++) {
            var ls = shellStress(bv, k, t, face * sides[bi]), x;
            if (id === 'p1' || id === 'p3') { var cc = (ls[0] + ls[1]) / 2, rr = Math.hypot((ls[0] - ls[1]) / 2, ls[2]); x = id === 'p1' ? cc + rr : cc - rr; }   // in the plane of the surface
            else {
              var P = PAIR[COMP.indexOf(id)], a = P[0], c = P[1], e1 = fr[k][0], e2 = fr[k][1];
              x = ls[0] * e1[a] * e1[c] + ls[1] * e2[a] * e2[c] + ls[2] * (e1[a] * e2[c] + e2[a] * e1[c]);
            }
            at[k] = x; take(b.nodes[k], x);
          }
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
    res.react = react; res.maxU = mx; res.maxUAt = at;
    if (bc.th) {   // a temperature load: what the free swelling alone would give is not stress, so it comes off the centre values
      var tc = bc.th.cen, tl = Infinity, th = -Infinity, T = bc.th.T;
      cen = cen || F.centres(ex.model, res.U);
      for (i = 0; i < cen.length; i++) cen[i] -= tc[i];
      for (i = 0; i < nn; i++) { if (T[i] < tl) tl = T[i]; if (T[i] > th) th = T[i]; }
      res.th = { T: T, t0: bc.th.t0, lo: tl, hi: th, even: bc.th.even, given: bc.th.given, ms: bc.th.ms };
    }
    var rec = recover(ex, res.U, cen); res.rec = rec;
    /* von Mises stress at the corners of every element, for colouring: 4 per shell element, 8 per brick */
    var nen = ex.kind === 'shell' ? 4 : 8, ne = ex.model.conn.length / nen, vm = new Float32Array(ne * nen), top = 0, topAt = -1;
    if (ex.kind === 'shell') {
      ex.blocks.forEach(function (b, bi) {
        var v = rec.blocks[bi], t = cfg.mats[b.mat].t, ni = b.dim[0], w = ni + 1, nodeVm = new Float32Array(b.nodes.length), k, e;
        for (k = 0; k < b.nodes.length; k++) { var a = shellStress(v, k, t, 1), c = shellStress(v, k, t, -1); nodeVm[k] = Math.max(F.vonMises2(a[0], a[1], a[2]), F.vonMises2(c[0], c[1], c[2])); if (nodeVm[k] > top) { top = nodeVm[k]; topAt = b.nodes[k]; } }
        for (e = 0; e < b.ne; e++) { var ii = e % ni, jj = (e / ni) | 0, q = jj * w + ii, o = (b.e0 + e) * 4; vm[o] = nodeVm[q]; vm[o + 1] = nodeVm[q + 1]; vm[o + 2] = nodeVm[q + w + 1]; vm[o + 3] = nodeVm[q + w]; }
      });
    } else {
      var nv = new Float32Array(nn);
      for (i = 0; i < nn; i++) { nv[i] = F.vonMises3(rec.nodal.subarray(i * 6, i * 6 + 6)); if (nv[i] > top) { top = nv[i]; topAt = i; } }
      for (i = 0; i < ne * 8; i++) vm[i] = nv[ex.model.conn[i]];
    }
    res.vm = vm; res.maxVm = top; res.maxVmAt = topAt;
    res.field = fields(ex, cfg, res);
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
    var sig = F.signature(m);
    if (sent.gen === gen && sent.sig === sig) return null;
    sent = { gen: gen, sig: sig };
    return { kind: m.kind, X: m.X, conn: m.conn, emat: m.emat };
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
    var E = ex.mats[0].E, m = E > 150e9 ? [45, 480, 12e-6] : E > 50e9 ? [160, 900, 23e-6] : [1.7, 880, 10e-6];   // steel, aluminium, concrete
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
    LIST: LIST, build: build, defaults: defaults, conditions: conditions, run: run, state: state, runBg: runBg, timeBg: timeBg, modesBg: modesBg, principal: principal, runModes: runModes, modesSteps: modesSteps, recover: recover, spread: spread, outside: outside, setShape: setShape, shape: shape, ownShape: ownShape, graded: graded, supportOf: supportOf, Mesh: Mesh, pickList: pickList, pickEnt: pickEnt, pickDir: pickDir, pickForce: pickForce, nearestNode: nearestNode, pickNodes: pickNodes, PSUP: PSUP, windOn: windOn };
})(typeof FEMS !== 'undefined' ? FEMS : require('./core3s.js'), typeof FEMHeat !== 'undefined' ? FEMHeat : require('./heat.js'));
if (typeof module !== 'undefined' && module.exports) module.exports = FEMSX;
