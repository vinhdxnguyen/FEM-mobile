// Checks the floater hull example: the hull the wind turbine stands on, by itself on its water and mooring springs, with its
// columns and pontoons as plates, as beams or as solid cells. The model three ways at its three levels, the balance of a body on
// springs, its slow modes, the three kinds against each other, and its place on the page.
'use strict';
const F = require('../src/core3s.js'), X = require('../src/models3s.js'), B3 = require('../src/core3d.js'), H = require('./harnessS.js');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
function near(a, b, rel, name) { ok(Math.abs(a - b) <= rel * Math.abs(b) + 1e-12, name, 'got ' + a + ' want ' + b); }
async function until(f) { for (let i = 0; i < 3000; i++) { if (f()) return true; await new Promise((r) => setTimeout(r, 20)); } return false; }
const KINDS = ['plates', 'beam', 'solid'], RHOW = 1025, MOOR = 25e3, SHELLS = [1797, 2616, 7272], CELLS = [1797, 2616, 7272];
// the movement of the top of outer column 1 along d: its node of the frame, or, where its deck is held by its own plates and that node
// stands apart (`follow`), the mean of its deck ring
const topOf = (ex, U, d) => { const n = ex.hull.at['c1:6'], f = (ex.follow || []).find((q) => q.n === n), ns = f ? f.to : [n]; let s = 0; ns.forEach((i) => { s += d[0] * U[6 * i] + d[1] * U[6 * i + 1] + d[2] * U[6 * i + 2]; }); return s / ns.length; };

// ---------- 1. the example and its choice ----------
{
  const it = X.LIST.filter((x) => x.id === 'hull')[0];
  ok(it && it.title === '3D Floater [cell/plate]' && it.kind === 'shell' && it.opts.length === 1 && it.opts[0].key === 'hull' && it.opts[0].choices.map((c) => c[0]).join() === 'plates,beam,solid', 'the hull is in the list, with a choice for its columns and pontoons');
  ok(X.build('hull', 0).opt.hull === 'plates' && X.build('hull', 0, { hull: 'beam' }).opt.hull === 'beam' && X.build('hull', 0, { hull: 'none' }).opt.hull === 'plates', 'it opens on plates, and a choice it does not know falls back to them');
  ok(!X.LIST.some((x) => x.id === 'floater'), 'its link is #hull, so the link #floater stays with the 3D floater screen');
}

// ---------- 2. the model three ways, and the balance of a body on springs ----------
const modes = {}, drops = {};
[0, 1, 2].forEach((lv) => KINDS.forEach((k) => {
  const ex = X.build('hull', lv, { hull: k }), cfg = X.defaults(ex), m = ex.model, tag = k + ', level ' + lv + ': ', nP = [3, 5, 8][lv], nS = [2, 4, 6][lv];
  const beams = m.lines.filter((l) => l.kind === 'beam').length, cells = m.solids ? m.solids.conn.length / 8 : 0;
  ok(m.conn.length / 4 === (k === 'plates' ? SHELLS[lv] : 0) && cells === (k === 'solid' ? CELLS[lv] : 0) && beams === 3 * nS + (k === 'beam' ? 4 * 6 + 3 * nP : 0), tag + 'plates, cells and beams are counted as its kind says', m.conn.length / 4 + ' ' + cells + ' ' + beams);
  ok(cfg.mats.length === 1 && cfg.mats[0].name === 'Floater wall' && cfg.mats[0].t === 0.05 && !!cfg.mats[0].fixed === (k !== 'plates'), tag + 'one steel for the wall, typed only where it is plates');
  ok(ex.hull.joints.length === (k === 'beam' ? 0 : 4 * 6 + 3 * (nP - 1)) && Object.keys(cfg.sup).length === 0 && ex.regions.length === 7 && ex.regions.filter((r) => r.sup.length === 1).length === 4, tag + 'bulkhead rings where there is a wall but at the decks, nothing held fast, four columns that can be');
  const wv = new Float64Array(m.X.length * 2); F.weight(m, [0, 0, -1], wv); let mass = 0; for (let i = 2; i < wv.length; i += 6) mass -= wv[i];
  near(mass, RHOW * B3.hullVolume(), 1e-9, tag + 'with its ballast it weighs what the hull pushes away at 20 m draft');
  ok(ex.ballast > 16e6 && ex.ballast < 17e6, tag + 'about 16,500 t of ballast, more than under the turbine', ex.ballast);
  const r = X.run(ex, cfg);
  ok(r.ok && r.checks.length === 2 && r.residual < 1e-5, tag + 'it solves on its springs and shows two checks', r.ok ? r.residual : r.error);
  if (!r.ok) return;
  ok(Math.abs(r.checks[0].diff) < 1e-3 && Math.abs(r.checks[0].ref - 0.4) < 1e-12, tag + 'the mooring takes the push: 400 mm of drift', r.checks[0].diff);
  ok(Math.abs(r.checks[1].diff) < 1e-3 && r.checks[1].fe > 0, tag + 'the two outer columns beside the push take its moment', r.checks[1].diff);
  ok([0, 1, 2].every((d) => Math.abs(r.load[d] + r.react[d]) < 1e-4 * r.gross), tag + 'the springs carry the load');
  // a column held: the checks of a floating body step aside
  const ch = X.defaults(ex); ch.sup['Centre column'] = 'fix'; ch.loads = [{ r: 'Outer column 1', k: 'f', v: 1e6, d: [0, 0, -1] }]; const rh = X.run(ex, ch);
  ok(rh.ok && rh.checks.length === 0, tag + 'with the centre column held it solves, with no check of a floating body', rh.error);
  if (rh.ok) drops[k + lv] = topOf(ex, rh.U, [0, 0, -1]);
  if (lv === 2) return;
  const md = X.runModes(ex, cfg, 10);
  ok(md.ok && md.modes.every((z) => !z.rigid), tag + 'ten modes, none taken for a free movement', md.ok ? '' : md.error);
  if (!md.ok) return;
  modes[k + lv] = md.modes.map((z) => z.f);
  near(md.modes[0].f, Math.sqrt(3 * MOOR / mass) / (2 * Math.PI), 0.01, tag + 'the slowest is the drift on the mooring');
  let kz = 0; m.points.forEach((p) => { if (p.k && p.k[2] > 0) kz += p.k[2]; });
  ok(md.modes.some((z) => Math.abs(z.f - Math.sqrt(kz / mass) / (2 * Math.PI)) < 0.01 * z.f), tag + 'the bob up and down on the water springs is among them');
  if (lv > 0) return;
  const c2 = X.defaults(ex); c2.g = 1; c2.loads.forEach((l) => { l.v = 0; }); const r2 = X.run(ex, c2);
  ok(r2.ok && Math.abs(r2.load[2]) < 1e-6 * r2.gross && Math.abs(r2.U[ex.hull.at['c0:4'] * 6 + 2]) < 0.2, tag + 'under its own weight the push of the water balances it', r2.ok ? r2.load[2] + ' of ' + r2.gross : r2.error);
  // the steel typed for the wall is the steel of every kind
  const c3 = X.defaults(ex); c3.mats[0].E /= 2; c3.sup['Centre column'] = 'fix'; c3.loads = ch.loads; const r3 = X.run(ex, c3);
  ok(r3.ok && rh.ok && topOf(ex, r3.U, [0, 0, -1]) > 1.8 * drops[k + lv], tag + 'half the stiffness of its steel, near twice the give', r3.ok ? topOf(ex, r3.U, [0, 0, -1]) / drops[k + lv] : r3.error);
}));

// ---------- 3. the three kinds against each other ----------
[0, 1, 2].forEach((lv) => {
  const b = drops['beam' + lv], p = drops['plates' + lv], s = drops['solid' + lv];
  // the plates are one piece with the columns and carry the joints themselves, where a beam has a rigid arm at each end: they give more
  ok(p / b > 1.1 && p / b < 1.25, 'level ' + lv + ': an outer column pushed down sinks on plates more than on beams, by 10 to 25 %', (p / b).toFixed(4));
  ok(Math.abs(s / p - 1) < 0.06, 'level ' + lv + ': and on solid cells, joined as the plates are, within 6 % of the plates', (s / p).toFixed(4));
  if (lv === 2) return;
  ['plates', 'solid'].forEach((k) => ok(modes[k + lv] && modes['beam' + lv] && modes[k + lv].slice(0, 6).every((f, i) => Math.abs(f - modes['beam' + lv][i]) < 0.03 * modes['beam' + lv][i]), 'level ' + lv + ': the six slow modes on ' + k + ' are those on beams, within 3 %', (modes[k + lv] || []).slice(0, 6).map((f) => f.toFixed(4)).join(' ')));
});

// ---------- 3a. the plates between two hulls of beams: one with a rigid arm at each end of a pontoon, one with none ----------
{
  const whole = B3.floater, e = B3.arm(0);
  const give = (k, lv, d, soft) => {
    let ex; B3.floater = soft ? (o) => whole(Object.assign({}, o, { rigid: false })) : whole;
    try { ex = X.build('hull', lv, { hull: k }); } finally { B3.floater = whole; }
    const q = X.defaults(ex); q.sup['Centre column'] = 'fix'; q.loads = [{ r: 'Outer column 1', k: 'f', v: 1e6, d: d }];
    const r = X.run(ex, q);
    return r.ok ? topOf(ex, r.U, d) : NaN;
  };
  [0, 1, 2].forEach((lv) => [['down', [0, 0, -1]], ['sideways', [-e[1], e[0], 0]], ['along its pontoon', [e[0], e[1], 0]]].forEach(([nm, d]) => {
    const stiff = give('beam', lv, d), soft = give('beam', lv, d, true), p = give('plates', lv, d), tag = 'level ' + lv + ', an outer column pushed ' + nm + ': ';
    ok(soft > 1.2 * stiff, tag + 'without rigid arms the hull of beams gives at least a fifth more than with them', (soft / stiff).toFixed(3));
    const c = lv < 2 ? give('solid', lv, d) : NaN;   // the cells, joined as the plates are, on the two coarser meshes
    if (lv < 2) ok(nm === 'along its pontoon' ? c > 0.98 * stiff && c < 1.15 * stiff : c > 1.05 * stiff && c < 0.95 * soft, tag + 'the solid cells, joined as the plates are, give as the plates do: between the two hulls of beams, or as the beams with rigid arms along the pontoon', (c / stiff).toFixed(3));
    if (nm === 'along its pontoon') ok(p > 0.98 * stiff && p < 1.15 * stiff, tag + 'the plates are as stiff as the beams with rigid arms, within 15 %: the decks the struts pull on are held by their plates alone, which give more on a finer mesh', (p / stiff).toFixed(3));
    else ok(p > 1.05 * stiff && p < 0.95 * soft, tag + 'the plates give between the two hulls of beams: their joints are not rigid, and no soft path is left', (p / stiff).toFixed(3) + ' ' + (soft / stiff).toFixed(3));
  }));
}

// ---------- 3b. the picture of the hull of beams: one body, with no gap between a pontoon and its columns ----------
[0, 1, 2].forEach((lv) => {
  const G = B3.GEO, m = X.build('hull', lv, { hull: 'beam' }).model, sk = F.partSkin(m, 0.1), tag = 'beams, level ' + lv + ': ';
  const pon = m.lines.map((l, i) => (l.kind === 'beam' && l.sec.kind === 'box' ? i : -1)).filter((i) => i >= 0), isPon = new Set(pon), pts = new Set();
  for (let q = 0; q < sk.ql.length; q++) if (isPon.has(sk.ql[q])) for (let k = 0; k < 4; k++) pts.add(sk.quad[4 * q + k]);
  let rMin = 1e9, rMax = 0, cut = 0, flat = 0, zLo = 1e9, zHi = -1e9;
  pts.forEach((v) => {
    const x = sk.V[3 * v], y = sk.V[3 * v + 1], z = sk.V[3 * v + 2], r = Math.hypot(x, y);
    rMin = Math.min(rMin, r); rMax = Math.max(rMax, r); zLo = Math.min(zLo, z); zHi = Math.max(zHi, z);
    if (Math.abs(r - G.pb / Math.sqrt(3)) < 1e-4) cut++;                 // a corner where two pontoons meet, 7.22 m out
    if (Math.abs(r - Math.hypot(G.R, G.pb / 2)) < 1e-4) flat++;          // a corner of the flat end at the middle of an outer column
  });
  ok(rMin < 1e-4, tag + 'the three pontoons are drawn to the middle of the centre column', rMin);
  ok(cut === 12 && flat === 12, tag + 'they meet each other along three corners, and each ends flat on the middle of its outer column', cut + ' ' + flat);
  ok(Math.abs(rMax - Math.hypot(G.R, G.pb / 2)) < 1e-4 && Math.abs(zLo - G.zk) < 1e-4 && Math.abs(zHi - (G.zp + G.ph / 2)) < 1e-4, tag + 'and they reach no further out, up or down than the hull does', rMax + ' ' + zLo + ' ' + zHi);
  const drawn = m.lines.filter((l) => l.draw), struts = drawn.filter((l) => l.sec.kind !== 'box');
  ok(drawn.length - struts.length === (pon.length === 3 ? 3 : 6) && struts.every((l) => (l.draw.a || 0) <= 0.5 && (l.draw.b || 0) <= 0.5), tag + 'only the end of a pontoon or of a strut is drawn past its node', drawn.length + ' ' + struts.length);
  for (let v = 0; v < sk.nv; v++) if (!isFinite(sk.V[3 * v]) || !isFinite(sk.V[3 * v + 1]) || !isFinite(sk.V[3 * v + 2])) { ok(false, tag + 'every point of the picture has a place'); break; }
});
{
  /* the picture alone changed: the model of beams solves to the same numbers with and without it */
  const ex = X.build('hull', 1, { hull: 'beam' }), cfg = X.defaults(ex), r1 = X.run(ex, cfg); ex.model.lines.forEach((l) => { delete l.draw; });
  const r2 = X.run(ex, cfg); let d = 0; for (let i = 0; i < r1.U.length; i++) d = Math.max(d, Math.abs(r1.U[i] - r2.U[i]));
  ok(r1.ok && r2.ok && d === 0, 'how a beam is drawn changes no number of the answer', d);
  ['plates', 'solid'].forEach((k) => ok(X.build('hull', 0, { hull: k }).model.lines.every((l) => !l.draw || l.sec.kind !== 'box'), 'as ' + k + ' the pontoons are walls, and no beam is drawn in their place'));
}

// ---------- 3c. the mesh of the hull of plates: columns and pontoons laid out so that their nodes can meet ----------
[0, 1, 2].forEach((lv) => {
  const G = B3.GEO, ex = X.build('hull', lv, { hull: 'plates' }), m = ex.model, tag = 'plates, level ' + lv + ': ', zd = G.zp + G.ph / 2, P = m.X;
  const zOf = (b) => Array.from(new Set(Array.from(b.nodes).map((n) => Math.round(P[3 * n + 2] * 1e6) / 1e6))).sort((x, y) => x - y);
  const walls = ex.blocks.filter((b) => b.wrap && /column/.test(b.name)), boxes = ex.blocks.filter((b) => b.wrap && /Pontoon/.test(b.name));
  ok(walls.length === 4 && boxes.length === 3, tag + 'four walls of columns and three boxes of pontoons', walls.length + ' ' + boxes.length);
  const rows = zOf(walls[0]), lowRows = rows.filter((z) => z <= zd + 1e-9);
  ok(walls.every((b) => b.dim[0] % 12 === 0 && zOf(b).join() === rows.join()) && rows.indexOf(zd) > 0 && G.colz.every((z) => rows.indexOf(z) >= 0), tag + 'round a column the count divides by twelve, and every column has a row at the deck of the pontoons and at each level of the frame', walls.map((b) => b.dim[0]).join() + ' | ' + rows.join(' '));
  ok(boxes.every((b) => zOf(b).join() === lowRows.join()) && lowRows[0] === G.zk && lowRows[lowRows.length - 1] === zd, tag + 'the keel of a pontoon is level with the keel of the columns, and the rows up its sides are the rows of a column', zOf(boxes[0]).join(' ') + ' | ' + lowRows.join(' '));
  const nb = boxes[0].dim[0] / 2 - (lowRows.length - 1), third = walls[0].dim[0] / 3 - nb, half = walls[1].dim[0] / 2 - nb;
  ok(nb >= 2 && third >= 2 && third % 2 === 0 && half >= 2 && half % 2 === 0, tag + 'a third of the centre column and half an outer column have as many elements as a pontoon is wide, and an even number over for its sides', nb + ' ' + third + ' ' + half);
  // the lines where they will meet are lines of nodes
  const has = (b, x, y) => Array.from(b.nodes).some((n) => Math.abs(P[3 * n + 2] - zd) < 1e-6 && Math.hypot(P[3 * n] - x, P[3 * n + 1] - y) < 1e-4);
  const rc = Math.hypot(P[3 * walls[0].nodes[0]], P[3 * walls[0].nodes[0] + 1]);
  let lines = 0;
  [0, 1, 2].forEach((k) => {
    const e = B3.arm(k), w = walls[k + 1], n0 = w.nodes[0], ro = Math.hypot(P[3 * n0] - G.R * e[0], P[3 * n0 + 1] - G.R * e[1]);
    if (has(walls[0], -rc * e[0], -rc * e[1])) lines++;                                   // between the two other pontoons
    if (has(w, G.R * e[0] - ro * e[1], G.R * e[1] + ro * e[0])) lines++;                 // where a side of the pontoon touches its outer column
    if (has(w, G.R * e[0] + ro * e[1], G.R * e[1] - ro * e[0])) lines++;
  });
  ok(lines === 9, tag + 'the centre column has a line of nodes between each two pontoons, and an outer column where each side of its pontoon touches it', lines);
});

// ---------- 3d. the hull of plates is one piece: round the centre column, and at the three outer columns ----------
[0, 1, 2].forEach((lv) => {
  const G = B3.GEO, ex = X.build('hull', lv, { hull: 'plates' }), m = ex.model, c = m.conn, P = m.X, tag = 'plates, level ' + lv + ': ', zd = G.zp + G.ph / 2;
  const wall = ex.blocks.filter((b) => b.wrap && b.name === 'Centre column')[0], box = ex.blocks.filter((b) => b.wrap && /Pontoon/.test(b.name))[0], nc = wall.dim[0], np = box.dim[0];
  const rm = Math.hypot(P[3 * wall.nodes[0]], P[3 * wall.nodes[0] + 1]), cnt = new Map(); let bad = 0, minA = 180, sharp = 0, sharpFar = 0;
  const outerW = ex.blocks.filter((b) => b.wrap && /Outer column/.test(b.name)), axes = [0, 1, 2].map((k) => { const e = B3.arm(k); return [G.R * e[0], G.R * e[1]]; });
  const rmo = Math.hypot(P[3 * outerW[0].nodes[0]] - axes[0][0], P[3 * outerW[0].nodes[0] + 1] - axes[0][1]);
  const onOuter = (n) => axes.some((c) => Math.abs(Math.hypot(P[3 * n] - c[0], P[3 * n + 1] - c[1]) - rmo) < 1e-6) && P[3 * n + 2] <= zd + 1e-9;
  for (let i = 0; i < c.length / 4; i++) {
    const q = [c[4 * i], c[4 * i + 1], c[4 * i + 2], c[4 * i + 3]]; if (new Set(q).size < 4) bad++;
    for (let k = 0; k < 4; k++) {
      const a = q[k], b = q[(k + 1) % 4], key = a < b ? a + '_' + b : b + '_' + a; cnt.set(key, (cnt.get(key) || 0) + 1);
      const o = q[(k + 3) % 4], u = [0, 1, 2].map((d) => P[3 * o + d] - P[3 * a + d]), v = [0, 1, 2].map((d) => P[3 * b + d] - P[3 * a + d]);
      const ang = Math.acos((u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / Math.hypot(u[0], u[1], u[2]) / Math.hypot(v[0], v[1], v[2])) * 180 / Math.PI;
      minA = Math.min(minA, ang); if (ang < 25) { sharp++; if (onOuter(a)) sharpFar++; }
    }
  }
  const rcn0 = (G.pb - 0.05) / 2 / Math.sin(Math.PI / 3), spoke = (n) => { const r = Math.hypot(P[3 * n], P[3 * n + 1]), a = Math.atan2(P[3 * n + 1], P[3 * n]) * 180 / Math.PI; return r > rm - 1e-6 && r < rcn0 + 1e-6 && Math.abs(a / 120 - Math.round(a / 120)) < 1e-6 && P[3 * n + 2] <= zd + 1e-9; };
  let free = 0, three = 0, more = 0, onRing = 0, onSpoke = 0, onFar = 0;
  cnt.forEach((v, key) => {
    const ab = key.split('_').map(Number), r = ab.map((n) => Math.hypot(P[3 * n], P[3 * n + 1])), z = ab.map((n) => P[3 * n + 2]);
    if (v === 1) free++;
    if (v > 3) more++;
    if (v === 3) { three++; if (r.every((x) => Math.abs(x - rm) < 1e-6) && z[0] === z[1] && (z[0] === G.zk || z[0] === zd)) onRing++; else if (spoke(ab[0]) && spoke(ab[1])) onSpoke++; else if (onOuter(ab[0]) && onOuter(ab[1])) onFar++; }
  });
  const nhh = new Set(Array.from(box.nodes).map((n) => Math.round(P[3 * n + 2] * 1e6))).size - 1;   // rows up the side of a pontoon
  ok(bad === 0 && free === 0, tag + 'the hull has no open edge left: it is one closed body', free);
  ok(onRing === 2 * nc && onSpoke > 0 && onFar === 3 * (nc + 2 * nhh) && onRing + onSpoke + onFar === three && more === 0, tag + 'three plates meet only on the wall of a column, at the keel, at the deck of the pontoons and where a side touches an outer column, and along the three bulkheads', three + ' ' + onRing + ' ' + onSpoke + ' ' + onFar + ' ' + more);
  ok(sharp === 12 && sharpFar === 12 && minA > 3.5, tag + 'the only sharp corners are the twelve points where a deck or a keel runs out between a side and the round wall of an outer column', sharp + ' ' + sharpFar + ' ' + minA.toFixed(1));
  // the corners where two pontoons meet: one line of nodes for both, from keel to deck
  const rcn = (G.pb - 0.05) / 2 / Math.sin(Math.PI / 3), rows = new Set(); let cornerN = 0;
  for (let n = 0; n < P.length / 3; n++) if (Math.abs(Math.hypot(P[3 * n], P[3 * n + 1]) - rcn) < 1e-6 && P[3 * n + 2] <= zd + 1e-9) { cornerN++; rows.add(P[3 * n + 2]); }
  ok(cornerN === 3 * rows.size && rows.has(G.zk) && rows.has(zd), tag + 'the sides of two pontoons share one line of nodes at each of the three corners between them', cornerN + ' ' + rows.size);
  ok(ex.regions.filter((r) => /Pontoon/.test(r.name)).every((r) => r.type === 'face' && r.elems.length === box.ne + (ex.blocks.filter((b) => b.name === r.name).reduce((sum, b) => sum + b.ne, 0) - box.ne)) && ex.blocks.filter((b) => b.name === 'Pontoon 1').length === 14, tag + 'the decks, the keels, the sides and the bulkhead at both columns belong to their pontoon');
  // the mouth of a pontoon holds no ring any more: no link of a bulkhead ends on a node of the wall within 8 m of the middle, outside the column
  const tied = new Set(); m.lines.forEach((l) => { if (l.kind === 'link' && l.inside) { tied.add(l.a); tied.add(l.b); } });
  let near0 = 0, nearFar = 0; const ax0 = axes[0];
  tied.forEach((n) => {
    const r = Math.hypot(P[3 * n], P[3 * n + 1]), rf = Math.hypot(P[3 * n] - ax0[0], P[3 * n + 1] - ax0[1]); if (P[3 * n + 2] > zd + 1e-9) return;
    if (r > rm + 1e-3 && r < 8) near0++; if (rf > rmo + 1e-3 && rf < 9) nearFar++;
  });
  ok(near0 === 0 && nearFar === 0, tag + 'beside a joint no rigid ring holds the wall of a pontoon, at the centre column or at an outer one: the plates carry the joints', near0 + ' ' + nearFar);
});

// ---------- 3e. the ties of the joined hull: every mass, spring and push of the water reaches the plates ----------
[0, 1, 2].forEach((lv) => {
  const ex = X.build('hull', lv, { hull: 'plates' }), m = ex.model, nn = m.X.length / 3, up = new Int32Array(nn).map((_, i) => i), tag = 'plates, level ' + lv + ': ';
  const root = (a) => { while (up[a] !== a) { up[a] = up[up[a]]; a = up[a]; } return a; }, join = (a, b) => { up[root(a)] = root(b); };
  for (let i = 0; i < m.conn.length / 4; i++) for (let k = 1; k < 4; k++) join(m.conn[4 * i], m.conn[4 * i + k]);
  m.lines.forEach((l) => join(l.a, l.b));
  const hull = root(m.conn[0]), Fv = new Float64Array(nn * 6); ex.afloat(Fv);
  const loaded = new Set(); m.points.forEach((p) => loaded.add(p.n)); for (let i = 0; i < nn; i++) if (Fv[6 * i + 2]) loaded.add(i);
  let off = 0; loaded.forEach((n) => { if (root(n) !== hull) off++; });
  ok(loaded.size > 20 && off === 0, tag + 'every node that carries ballast, a water spring, a mooring spring or the push of the water is tied into the plates', loaded.size + ' ' + off);
  // the ballast and the push of the water at each end of a pontoon sit at the wall of its column, on the link to the column's ring at the level of the pontoons
  const at = ex.hull.at, c0 = at['c0:1'], ends = Object.keys(ex.hull.share).map(Number).filter((n) => m.lines.some((l) => l.kind === 'link' && ((l.a === n && l.b === c0) || (l.b === n && l.a === c0))));
  ok(ends.length === 3 && ends.every((n) => Math.abs(Math.hypot(m.X[3 * n], m.X[3 * n + 1]) - B3.GEO.rc) < 1e-9), tag + 'the share of each pontoon next to the centre column sits at the wall of that column', ends.length);
});

// ---------- 3f. the largest stress at a sharp corner of the mesh is named as such ----------
[0, 1, 2].forEach((lv) => {
  const ex = X.build('hull', lv, { hull: 'plates' }), tag = 'plates, level ' + lv + ': ';
  ok(ex.blocks.filter((b) => b.sharp).length === 12, tag + 'the twelve elements that run out to a point where a side of a pontoon touches its column are marked');
  const c = X.defaults(ex); c.sup['Centre column'] = 'fix'; c.loads = [{ r: 'Outer column 1', k: 'f', v: 1e6, d: [0, 0, -1] }]; const r = X.run(ex, c), r0 = X.run(ex, X.defaults(ex));
  ok(r.ok && r.maxVmSharp === true && r0.ok && r0.maxVmSharp === false, tag + 'with an outer column pushed down the largest stress sits on a node of such an element, next to its sharp point, and the result says so; with the push on the centre column it does not', r.maxVmSharp + ' ' + r0.maxVmSharp);
});

{
  // the cells are laid on those plates, with the same twelve sharp elements: on the fine mesh the largest stress sits on one of them, and the result says so
  const ex = X.build('hull', 2, { hull: 'solid' }), c = X.defaults(ex); c.sup['Centre column'] = 'fix'; c.loads = [{ r: 'Outer column 1', k: 'f', v: 1e6, d: [0, 0, -1] }]; const r = X.run(ex, c);
  ok(ex.solidBlocks.filter((b) => b.sharp).length === 12 && r.ok && r.maxVmSharp === true, 'solid, level 2: the twelve sharp cells are marked, and a largest stress on one of them is named as such', r.maxVmSharp);
}

// ---------- 3g. the ends of the struts: on plates and cells tied to the wall they cover, on beams a hidden stiff arm; nothing shows above the columns ----------
[['hull', { hull: 'plates' }], ['hull', { hull: 'beam' }], ['hull', { hull: 'solid' }], ['turbine', { floater: 'plates' }], ['turbine', { floater: 'solid' }], ['turbine', { floater: 'beam' }]].forEach(([id, opt]) => {
  const ex = X.build(id, 0, opt), m = ex.model, S = F.partSkin(m, 1), V = S.V, kind = Object.values(opt)[0], tag = id + ', ' + kind + ': ', P = m.X, z = (n) => P[3 * n + 2];
  const tops = [0, 1, 2, 3].map((c) => ex.hull.at['c' + c + ':6']), arms = m.lines.filter((l) => l.kind === 'link' && (tops.includes(l.a) || tops.includes(l.b)) && [z(l.a), z(l.b)].sort().join() === [B3.GEO.zs, B3.GEO.zt].sort().join());
  let above = 0;
  for (let q = 0; q < S.kind.length; q++) if (S.kind[q] === 1) for (let k = 0; k < 4; k++) { const v = S.quad[4 * q + k]; if (V[3 * v + 2] > 15 + 1e-9 && V[3 * v + 2] < 16.5 && Math.hypot(V[3 * v], V[3 * v + 1]) < 60) above++; }
  if (!ex.hull.skin) { ok(arms.length === 6 && arms.every((l) => l.inside) && ex.hull.welds.length === 0 && above === 0, tag + 'each end of a strut hangs on a hidden stiff arm from the middle of its column, and no link shows above the columns', arms.length + ' ' + above); return; }
  const zb = B3.GEO.zs - B3.GEO.ds / 2, per = kind === 'solid' ? 18 : 6;
  const welded = ex.hull.welds.length === 6 && ex.hull.welds.every((w) => w.lines.length === per && w.lines.every((i) => { const l = m.lines[i], n = l.b; return l.kind === 'link' && l.inside && l.a === w.centre && z(n) > zb - 0.05 && z(n) < B3.GEO.zt + 0.05 && Math.hypot(P[3 * n] - P[3 * w.centre], P[3 * n + 1] - P[3 * w.centre + 1]) < B3.GEO.ds / 2 + 1.7; }));
  ok(arms.length === 0 && welded && above === 0, tag + 'each end of a strut is tied to the wall it covers, from its lower edge up to the deck, on ' + per + ' nodes, hidden, and no link shows above the columns', arms.length + ' ' + welded + ' ' + above);
  const fol = ex.follow.map((f) => f.n), under = id === 'turbine';
  ok(fol.length === (under ? 3 : 4) && tops.slice(1).every((n) => fol.includes(n)) && fol.includes(tops[0]) === !under && m.lines.every((l) => !fol.includes(l.a) && !fol.includes(l.b)) && ex.hull.joints.some((j) => j.centre === tops[0]) === under,
    tag + 'the deck of each outer column is held by its own plates, with no ring tied to the frame there' + (under ? ', and the centre column keeps its ring under the tower' : ', and so is the centre column\'s'), fol.length);
});
// ---------- 3h. the springs that hold the floater are drawn as signs, not as legs hidden in the columns ----------
[['hull', { hull: 'plates' }], ['hull', { hull: 'beam' }], ['hull', { hull: 'solid' }], ['turbine', { floater: 'plates' }], ['turbine', { floater: 'solid' }], ['turbine', { floater: 'beam' }]].forEach(([id, opt]) => {
  const ex = X.build(id, 0, opt), m = ex.model, P = m.X, at = ex.hull.at, tag = id + ', ' + Object.values(opt)[0] + ': ', S = F.partSkin(m, 1);
  const sp = m.points.filter((p) => p.k), water = sp.filter((p) => p.sign === 'water'), moor = sp.filter((p) => p.sign === 'moor');
  ok(sp.length === 7 && sp.every((p) => p.inside) && water.length === 4 && moor.length === 3 && water.every((p, c) => p.n === at['c' + c + ':1'] && !p.at) && S.kind.every((k) => k !== 4),
    tag + 'its four water springs and three mooring springs are marked as signs, and no leg is drawn for them', sp.length + ' ' + water.length + ' ' + moor.length);
  ok(moor.every((p, i) => { const n = p.n, x = P[3 * n], y = P[3 * n + 1], r = Math.hypot(x, y); return n === at['c' + (i + 1) + ':2'] && Math.abs(Math.hypot(p.at[0] - x, p.at[1] - y) - B3.GEO.ro) < 1e-9 && p.at[2] === P[3 * n + 2] && Math.abs(p.out[0] - x / r) < 1e-12 && Math.abs(p.out[1] - y / r) < 1e-12 && p.out[2] === 0 && p.at[0] * x + p.at[1] * y > r * r; }),
    tag + 'each mooring sign starts on the wall of its outer column at the fairlead and points away from the centre');
});

{
  // a load or a support on the frame node at the deck of a column of cells goes to the deck ring, and the node itself is held still
  const ex = X.build('hull', 0, { hull: 'solid' }), c = X.defaults(ex); c.g = 0; c.sup['Outer column 1'] = 'fix'; c.loads = [{ r: 'Outer column 1', k: 'f', v: 1e6, d: [0, 0, -1] }];
  const bc = X.conditions(ex, c), f = ex.follow.find((q) => q.n === ex.hull.at['c1:6']);
  ok(!!f && Math.abs(bc.total[2] + 1e6) < 1e-3 && [0, 1, 2, 3, 4, 5].every((d) => bc.F[f.n * 6 + d] === 0 && bc.fix[f.n * 6 + d] === 1) && f.to.every((n) => bc.fix[6 * n] && bc.fix[6 * n + 1] && bc.fix[6 * n + 2]) && f.to.every((n) => bc.F[6 * n + 2] < 0),
    'cells: what a load or a support of a column puts on the node of the frame at its deck goes to the deck ring, and that node is held still', bc.total[2]);
}

// ---------- 4. on the page ----------
(async () => {
  const toast = (t) => { const e = t.doc.getElementById('toastS'); return e.hidden ? '' : e.textContent; };
  const parts = (t) => t.doc.getElementById('partsS');
  let t = H.open({ hash: '#hull' }); await t.wait(10); t.frame();
  ok(t.ex().id === 'hull' && t.ex().title === '3D Floater [cell/plate]' && t.ex().opt.hull === 'plates' && t.errors.length === 0, 'the page opens on the hull from its link, as plates', t.errors.join('|'));
  t.click('#bSParams'); await t.wait(10);
  const rows = Array.from(parts(t).querySelectorAll('.part')).map((r) => r.firstChild.textContent + ':' + (r.querySelector('b') ? r.querySelector('b').textContent : Array.from(r.querySelectorAll('button')).map((b) => b.textContent + (b.classList.contains('on') ? '*' : '')).join('/')));
  ok(!parts(t).hidden && rows.join() === 'Struts:Beam,Ballast:Mass,Water and mooring:Springs,Columns and pontoons:Plates*/Beam/Solid cells', 'the list of parts names the struts, the ballast and the springs, and offers the hull three ways', rows.join());
  ok(/^2,616 shell elements/.test(t.text('meshSInfo')) && /7 springs to the ground/.test(t.text('meshSInfo')) && /Floater wall thickness/.test(t.text('matS')), 'as plates the mesh line counts its shell elements, and its wall can be typed', t.text('meshSInfo'));
  t.click('#modelS [data-xs]');
  for (const k of KINDS) {
    if (t.ex().opt.hull !== k) { t.click('#bSParams'); await t.wait(10); t.click('#partsS [data-po="hull:' + k + '"]'); t.click('#modelS [data-xs]'); }
    ok(t.ex().opt.hull === k && t.errors.length === 0, k + ': a tap on its name builds the hull that way', t.errors.join('|'));
    t.click('#bSParams'); await t.wait(10);
    const line = t.text('meshSInfo');
    ok(k === 'plates' ? /shell elements/.test(line) : !/shell elements/.test(line) && (k === 'beam' ? /^51 beams/.test(line) : /2,616 solid cells/.test(line)), k + ': the mesh line counts what the hull is made of, and no plates where it has none', line);
    ok(/Floater wall thickness/.test(t.text('matS')) === (k === 'plates'), k + ': the wall is typed only as plates');
    t.click('#modelS [data-xs]');
    t.api().solve(); ok(await until(() => !!t.ui().result && !t.api().busy()), k + ': it solves on the page', toast(t));
    const r = t.ui().result; t.frame();
    ok(r && r.checks.length === 2 && Math.abs(r.checks[0].diff) < 1e-3 && Math.abs(r.checks[1].diff) < 1e-3 && t.errors.length === 0, k + ': drift and tilt are the balance of a body on springs, and it draws', t.errors.join('|'));
    t.click('#bSDetails'); const body = t.text('detSBody');
    ok(/Drift of the floater along the push/.test(body) && /Largest stress \(von Mises\)/.test(body) && !/NaN|undefined|Infinity/.test(body), k + ': Details shows the checks and the largest stress, with no broken number', body.slice(0, 160));
    ok(k === 'plates' ? /two faces of the plate/.test(body) && /Stress components/.test(body) : !/two faces of the plate/.test(body) && !/Stress components/.test(body) && !/no single point/.test(body) && (k === 'beam' ? /in the wall of a beam/.test(body) : /in the solid cells/.test(body)), k + ': and speaks of plates only where the hull has them', body.slice(0, 260));
    ok(!/runs out to a sharp point/.test(body), k + ': with the push on the centre column the largest stress is not at a sharp corner, and Details says nothing of one');
    t.click('#detailsS [data-xs]');
    if (k === 'plates') {   // an outer column pushed down: the largest stress sits where a side of its pontoon touches it, and Details says what that point is
      const keep = t.cfg().loads; t.cfg().sup['Centre column'] = 'fix'; t.cfg().loads = [{ r: 'Outer column 1', k: 'f', v: 1e6, d: [0, 0, -1] }];
      t.api().solve(); ok(await until(() => !!t.ui().result && !t.api().busy()), 'plates: with an outer column pushed down it solves', toast(t));
      t.click('#bSDetails'); ok(/runs out to a sharp point/.test(t.text('detSBody')) && /grows as the mesh gets finer/.test(t.text('detSBody')), 'plates: Details says the largest stress sits at a sharp corner of the mesh', t.text('detSBody').slice(0, 300));
      t.click('#detailsS [data-xs]'); delete t.cfg().sup['Centre column']; t.cfg().loads = keep;
      t.api().solve(); await until(() => !!t.ui().result && !t.api().busy());
    }
    // a tap on the picture and a column held: nothing breaks on a hull without plates
    t.tapScreen(195, 300); t.frame(); ok(t.errors.length === 0, k + ': a tap on the picture is taken without an error', t.errors.join('|'));
    ok(t.api().modes(10) === true && t.ui().mode === 'modes' && t.ui().modes.list.length === 10 && t.ui().modes.nRigid === 0 && Math.abs(t.ui().modes.list[0].f - 0.0096) < 0.0004, k + ': Modes shows ten, the slow drift on the mooring first', toast(t));
    t.frame(); ok(t.errors.length === 0, k + ': and draws them', t.errors.join('|'));
    t.cfg().sup['Outer column 1'] = 'fix'; t.api().solve(); ok(await until(() => !!t.ui().result && !t.api().busy()), k + ': with an outer column held it solves', toast(t));
    ok(t.ui().result && t.ui().result.checks.length === 0 && Math.abs(t.ui().result.U[t.ex().hull.at['c1:4'] * 6 + 1]) < 1e-12, k + ': the column stays where it is, and the checks of a floating body step aside');
    delete t.cfg().sup['Outer column 1'];
  }
  // the choice is kept with the page
  ok(t.S().opt && t.S().opt.hull && t.S().opt.hull.hull === 'solid', 'the page remembers how the hull was left', JSON.stringify(t.S().opt));
  t.api().pick('turbine'); await t.wait(10);
  ok(t.ex().id === 'turbine' && t.ex().opt.floater === 'inside' && t.errors.length === 0, 'the wind turbine keeps its own choices beside it', t.errors.join('|'));
  t.close();

  // ---------- the draft, set in Parameters ----------
  {
    const ex = X.build('hull', 0, { hull: 'plates' }), V = (d) => B3.hullVolume(d);
    ok(X.defaults(ex).draft === 20 && ex.water && ex.water.range.join() === '7.5,34.5', 'the floater starts at its drawn draft of 20 m, and the draft keeps the waterline on the columns');
    near(V(20), B3.hullVolume(), 1e-12, 'the hull volume at 20 m is the drawn one');
    near(V(30) - V(20), 10 * Math.PI * (B3.GEO.rc ** 2 + 3 * B3.GEO.ro ** 2), 1e-9, 'ten metres deeper adds ten metres of the four columns');
    near(ex.water.ballastAt(30) - ex.water.ballastAt(20), RHOW * (V(30) - V(20)), 1e-9, 'and that much more water as ballast');
    const run = (d, g) => { const c = X.defaults(ex); c.draft = d; if (g) { c.g = 1; c.loads.forEach((l) => { l.v = 0; }); } return X.run(ex, c); };
    for (const d of [12, 20, 30]) {
      const r = run(d, 1); let net = 0; for (let i = 2; i < r.F.length; i += 6) net += r.F[i];
      ok(r.ok && Math.abs(net) < 1e-6 * RHOW * 9.81 * V(d), 'at ' + d + ' m the own weight and the push of the water balance', net);
    }
    const a = run(20), b = run(30);
    near(b.maxU, a.maxU, 1e-9, 'the draft does not change how it drifts and tilts under the push');
    const m = (d) => { const c = X.defaults(ex); c.draft = d; return X.runModes(ex, c, 8).modes; }, m20 = m(20), m30 = m(30);
    ok(m30[3].f < m20[3].f && m30[0].f < m20[0].f, 'with more ballast at 30 m it bobs and drifts more slowly', m20[3].f + ' ' + m30[3].f);
    near(m30[3].f / m20[3].f, Math.sqrt(V(20) / V(30)), 0.01, 'on the same water springs, bobbing goes with one over the root of the mass, which is the water it pushes away');
  }

  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('FAIL the test stopped: ' + (e && e.stack || e)); process.exit(1); });
