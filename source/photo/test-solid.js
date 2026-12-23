// Tests of the model made from an outline (solid.js): its sizes, the rule when one of them is changed, and its closed surface.
// Run from this folder: node test-solid.js     It needs the build folder's packages (npm install in ../build) to read the JPEG files.
const fs = require('fs');
const path = require('path');
const { loadImage, createCanvas } = require('../build/node_modules/@napi-rs/canvas');
const P = require('./outline.js');
const F = require('./solid.js');
const dir = path.join(__dirname, 'pictures'), PI = Math.PI;
const truth = JSON.parse(fs.readFileSync(path.join(dir, 'truth.json'), 'utf8'));

let pass = 0, fail = 0;
function ok(cond, name, extra) { if (cond) pass++; else { fail++; console.log('FAIL  ' + name + (extra !== undefined ? '   ' + extra : '')); } }
function near(a, b, tol) { return Math.abs(a - b) <= tol; }
function size(p, key) { const s = F.sizes(p).find((q) => q.key === key); return s ? s.v : NaN; }
async function pixels(name) {
  const im = await loadImage(path.join(dir, name + '.jpg')), c = createCanvas(im.width, im.height), g = c.getContext('2d');
  g.drawImage(im, 0, 0); return g.getImageData(0, 0, im.width, im.height);
}
// outlines in picture points, y down, as a photo gives them
const flat = (pts) => ({ pts, sweep: pts.map(() => 0) });
const circle = (x, y, r) => ({ pts: [[x - r, y], [x + r, y]], sweep: [PI, PI] });
const rounded = (w, h, r) => ({ pts: [[r, 0], [w - r, 0], [w, r], [w, h - r], [w - r, h], [r, h], [0, h - r], [0, r]], sweep: [0, PI / 2, 0, PI / 2, 0, PI / 2, 0, PI / 2] });
const slot = (L, r) => ({ pts: [[r, 0], [r + L, 0], [r + L, 2 * r], [r, 2 * r]], sweep: [0, PI, 0, PI] });
const make = (o, holes, d) => { const p = F.fromPhoto(o, holes || [], 0.001); p.depth = d || null; return p; };
const set = (p, key, v, keep) => { const r = F.change(p, key, v, keep); return r.part || null; };
const whole = (p) => F.measure(F.surface(p, 720));

(async () => {
  // ---- known shapes: volume and a closed surface ----
  const known = [
    ['a block of 300 by 200 by 50 mm', make(flat([[0, 0], [300, 0], [300, 200], [0, 200]]), [], 0.05), 0.3 * 0.2 * 0.05, 2 * (0.3 * 0.2 + 0.3 * 0.05 + 0.2 * 0.05)],
    ['a disc of 120 mm across, 10 mm thick', make(circle(60, 60, 60), [], 0.01), PI * 0.06 * 0.06 * 0.01, 2 * PI * 0.06 * 0.06 + PI * 0.12 * 0.01],
    ['a plate with a round hole', make(flat([[0, 0], [300, 0], [300, 200], [0, 200]]), [circle(100, 90, 40)], 0.02), (0.3 * 0.2 - PI * 0.04 * 0.04) * 0.02, 2 * (0.06 - PI * 0.0016) + (1 + PI * 0.08) * 0.02],
    ['a slot with round ends', make(slot(200, 50), [], 0.03), (0.2 * 0.1 + PI * 0.05 * 0.05) * 0.03, 2 * (0.02 + PI * 0.0025) + (0.4 + PI * 0.1) * 0.03],
    ['a plate with rounded corners', make(rounded(400, 200, 40), [], 0.02), (0.4 * 0.2 - (4 - PI) * 0.0016) * 0.02, 2 * (0.08 - (4 - PI) * 0.0016) + (2 * 0.32 + 2 * 0.12 + PI * 0.08) * 0.02],
    ['a bracket with six sides', make(flat([[0, 0], [90, 0], [90, 210], [260, 210], [260, 300], [0, 300]]), [], 0.012), (0.09 * 0.3 + 0.17 * 0.09) * 0.012, 2 * (0.027 + 0.0153) + (0.26 + 0.3) * 2 * 0.012],
    ['an arch, with an arc that bends inward', make({ pts: [[0, 240], [0, 140], [280, 140], [280, 240], [210, 240], [210, 140], [70, 140], [70, 240]], sweep: [0, PI, 0, 0, 0, -PI, 0, 0] }, [], 0.05), (PI / 2 * (0.14 * 0.14 - 0.07 * 0.07) + 2 * 0.07 * 0.1) * 0.05, null]
  ];
  known.forEach(([name, p, V, A]) => {
    const m = whole(p), c = F.measure(F.surface(p));
    ok(F.check(p) === '', name + ' is sound', F.check(p));
    ok(near(F.volume(p), V, 1e-12 * V), name + ': its volume is exact', F.volume(p) / V);
    ok(m.closed && c.closed, name + ': its surface is closed');
    ok(near(m.volume, V, 3e-5 * V), name + ': the surface holds that volume, with its triangles facing out', m.volume / V);
    if (A) ok(near(m.area, A, 3e-5 * A), name + ': and has the right area', m.area / A);
  });
  const block = known[0][1];
  ok(near(size(block, 'w'), 0.3, 1e-12) && near(size(block, 'h'), 0.2, 1e-12) && size(block, 'd') === 0.05, 'width, height and depth of the block');
  ok(F.fromPhoto(flat([[0, 0], [1, 0], [1, 1]]), [], 1).depth === null, 'the depth is not guessed: it is empty until it is typed');
  {
    const s = F.surface(block), X = s.X; let hi = [0, 0, 0]; for (let i = 0; i < X.length; i++) hi[i % 3] = Math.max(hi[i % 3], X[i]);
    ok(near(hi[0], 0.3, 1e-12) && near(hi[1], 0.05, 1e-12) && near(hi[2], 0.2, 1e-12) && Math.min(...X) === 0, 'the surface stands at the origin: width along x, depth along y, height along z', hi);
    ok(s.faces.map((q) => q.of).join() === 'front,back,side 0,side 1,side 2,side 3', 'every face has its name', s.faces.map((q) => q.of).join());
    const cut = { X, tri: s.tri.slice(3), face: s.face };
    ok(F.measure(cut).closed === false, 'a surface with a triangle missing is told as open');
  }
  // up in the photo is up in the model, left stays left, and the outline runs anticlockwise whichever way it was traced
  {
    const L = [[0, 0], [90, 0], [90, 210], [260, 210], [260, 300], [0, 300]], a = make(flat(L)), b = make(flat(L.slice().reverse()));
    const at = (p, x, y) => F.inside(p.o.pts, x, y);
    ok(at(a, 0.04, 0.28) && !at(a, 0.2, 0.28) && at(a, 0.2, 0.04), 'the L of a bracket stands as it does in the photo');
    ok(F.area(a) > 0 && near(F.area(a), F.area(b), 1e-15), 'either way round gives the same model');
  }

  // ---- changing sizes: only what the rule says may change does ----
  const plate = make(rounded(400, 200, 40), [circle(100, 100, 20), circle(300, 100, 20)], 0.02);
  const sides = F.sizes(plate).filter((q) => /^s/.test(q.key)), len = sides.filter((q) => q.name === 'Length'), rad = sides.filter((q) => q.name === 'Radius');
  ok(len.length === 4 && rad.length === 4 && rad.every((q) => near(q.v, 0.04, 1e-12)), 'four lengths and four radii', JSON.stringify(sides));
  let q = set(plate, 'w', 0.5);
  ok(q && near(size(q, 'w'), 0.5, 1e-9) && near(size(q, 'h'), 0.2, 1e-9), 'a wider plate keeps its height');
  ok(q && F.sizes(q).filter((s) => s.name === 'Radius').every((s) => near(s.v, 0.04, 1e-9)), 'its corners keep their radius');
  ok(q && near(size(q, 'c0'), 0.04, 1e-12) && near(size(q, 'c1'), 0.04, 1e-12), 'and its holes their diameter');
  // between the corners 0.32 m, less two holes of 0.04, leaves three straight parts of 0.04, 0.16 and 0.04 that share the 0.1 m
  ok(q && near(size(q, 'x0'), 0.1 + 0.1 * 0.04 / 0.24, 1e-9) && near(size(q, 'x1'), 0.3 + 0.1 * 0.2 / 0.24, 1e-9) && near(size(q, 'y0'), 0.1, 1e-9), 'the holes move along with the straight parts round them', [size(q, 'x0'), size(q, 'x1')]);
  ok(q && q.depth === 0.02 && near(size(plate, 'w'), 0.4, 1e-12), 'the depth stays, and the model given is left as it was');
  const long = len.find((s) => near(s.v, 0.32, 1e-9)).key, lower = set(plate, long, 0.4);
  ok(lower && near(size(lower, long), 0.4, 1e-12) && near(size(lower, 'w'), 0.48, 1e-9) && near(size(lower, 'h'), 0.2, 1e-9), 'one long side set to 400 mm makes the plate 480 wide', lower && size(lower, 'w'));
  q = set(plate, rad[0].key, 0.06);
  ok(q && near(size(q, rad[0].key), 0.06, 1e-9) && near(size(q, rad[1].key), 0.04, 1e-12) && near(size(q, 'w'), 0.4, 1e-9) && near(size(q, 'h'), 0.2, 1e-9), 'one corner gets another radius and nothing else changes');
  ok(q && F.measure(F.surface(q)).closed, 'and the model stays closed');
  let no = F.change(plate, rad[0].key, 0.17);
  ok(no.why && /does not fit/.test(no.why) && near(no.most, 0.1597, 0.0005), 'a radius with no room is refused, with the largest there is', no.why + ' ' + no.most);
  no = F.change(plate, 'w', 0.07);
  ok(no.why && /round parts/.test(no.why), 'a width below that of the round corners is refused', no.why);
  q = set(plate, 'w', 0.8, true);
  ok(q && near(size(q, 'h'), 0.4, 1e-9) && F.sizes(q).filter((s) => s.name === 'Radius').every((s) => near(s.v, 0.08, 1e-9)) && near(size(q, 'c0'), 0.08, 1e-9) && near(size(q, 'x0'), 0.2, 1e-9) && q.depth === 0.02, 'Keep proportions scales the whole outline and its holes, and leaves the depth');
  q = set(plate, 'd', 0.05);
  ok(q && q.depth === 0.05 && near(F.volume(q), 2.5 * F.volume(plate), 1e-12), 'the depth changes alone');

  // a slot: its height is all round ends, so they grow with it, and the length over all is held by the straight sides
  const sl = make(slot(200, 50), [], 0.02);
  q = set(sl, 'h', 0.14);
  ok(q && near(size(q, 'h'), 0.14, 1e-9) && near(size(q, 'w'), 0.3, 1e-8), 'a higher slot keeps its length', q && size(q, 'w'));
  ok(q && F.sizes(q).filter((s) => s.name === 'Radius').every((s) => near(s.v, 0.07, 1e-9)) && F.sizes(q).filter((s) => s.name === 'Length').every((s) => near(s.v, 0.16, 1e-8)), 'its ends stay half circles and its straight sides give the room', q && JSON.stringify(F.sizes(q).map((s) => [s.key, s.v])));
  q = set(sl, F.sizes(sl).find((s) => s.name === 'Radius').key, 0.03);
  ok(q && near(size(q, 'h'), 0.06, 1e-9) && near(F.area(q), 0.2 * 0.06 + PI * 0.0009, 1e-9), 'a round end with a smaller radius makes the whole slot slimmer', q && size(q, 'h'));
  // a disc has one size
  const disc = make(circle(60, 60, 60), [circle(60, 60, 15)], 0.01);
  ['w', 'h', 's0'].forEach((key) => {
    const v = key === 's0' ? 0.1 : 0.2, r = F.change(disc, key, v).part;
    ok(r && near(size(r, 'w'), 0.2, 1e-8) && near(size(r, 'h'), 0.2, 1e-8) && F.ring(r.o) && near(size(r, 'c0'), 0.03, 1e-12) && near(size(r, 'x0'), 0.1, 1e-8) && near(size(r, 'y0'), 0.1, 1e-8), 'a disc stays round when its ' + key + ' is changed, with its hole in the middle', r && JSON.stringify([size(r, 'w'), size(r, 'h'), size(r, 'x0'), size(r, 'y0')]));
  });
  // a bracket: a length moves what lies beyond it and nothing else
  const br = make(flat([[0, 0], [90, 0], [90, 210], [260, 210], [260, 300], [0, 300]]), [circle(45, 40, 15)], 0.012);
  const foot = F.sizes(br).find((s) => near(s.v, 0.17, 1e-12)).key;
  q = set(br, foot, 0.3);
  ok(q && near(size(q, 'w'), 0.39, 1e-12) && near(size(q, 'h'), 0.3, 1e-12) && near(size(q, 'x0'), 0.045, 1e-12) && near(size(q, 'y0'), 0.26, 1e-12), 'a longer foot leaves the upright leg and its hole where they are');
  // a hole: its own sizes, and what stops it
  const hp = make(flat([[0, 0], [300, 0], [300, 200], [0, 200]]), [circle(100, 90, 40), { pts: [[180, 60], [240, 60], [240, 120], [180, 120]], sweep: [0, 0, 0, 0] }], 0.02);
  q = set(hp, 'c0', 0.05); ok(q && near(size(q, 'c0'), 0.05, 1e-12) && near(size(q, 'x0'), 0.1, 1e-12) && near(size(q, 'y0'), 0.11, 1e-12), 'a hole gets another diameter round its own middle');
  q = set(hp, 'x0', 0.06); ok(q && near(size(q, 'x0'), 0.06, 1e-12) && near(size(q, 'y0'), 0.11, 1e-12), 'a hole is moved by typing where it sits');
  q = set(hp, 'a1', 0.08); ok(q && near(size(q, 'a1'), 0.08, 1e-12) && near(size(q, 'b1'), 0.06, 1e-12) && near(size(q, 'x1'), 0.21, 1e-12), 'a square hole can be made wider');
  no = F.change(hp, 'x0', 0.03); ok(no.why === 'Hole 1 would run over the edge.', 'a hole over the edge is refused', no.why);
  no = F.change(hp, 'c0', 0.18); ok(/^Hole 1 (would run over the edge|and hole 2 would run into each other)\.$/.test(no.why || ''), 'so is one that is too large', no.why);
  no = F.change(hp, 'x0', 0.17); ok(no.why === 'Hole 1 and hole 2 would run into each other.', 'and one that runs into another', no.why);
  ok(F.change(hp, 'w', 0).why && F.change(hp, 'w', -1).why && F.change(hp, 'w', NaN).why && F.change(hp, 'd', 1e9).why && F.change(hp, 'c7', 1).why, 'sizes that make no sense are refused');
  ok(F.check(make({ pts: [[0, 0], [100, 100], [100, 0], [0, 100]], sweep: [0, 0, 0, 0] })) === 'The outline would cross itself.', 'an outline that crosses itself is told');

  // ---- saved and read back ----
  const back = F.read(JSON.parse(JSON.stringify(plate)));
  ok(back && JSON.stringify(back) === JSON.stringify(plate), 'a model comes back as it was saved');
  ok([null, {}, { v: 1, kind: 'extrude' }, Object.assign({}, plate, { depth: null }), Object.assign({}, plate, { o: { pts: [[0, 0], [1, null]], sweep: [0, 0] } }), Object.assign({}, plate, { kind: 'other' }), 'x', 5].every((d) => F.read(d) === null), 'anything else is refused');

  // ---- many made-up shapes: every size can be set, the rule holds and the surface stays closed ----
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let tried = 0, set1 = 0, bad = [];
  for (let c = 0; c < 220; c++) {
    const n = 3 + Math.floor(rnd() * 9), pts = [], sweep = [], holes = [];
    for (let i = 0; i < n; i++) { const a = 2 * PI * (i + 0.7 * rnd()) / n, r = 60 + 90 * rnd(); pts.push([200 + r * Math.cos(a), 200 + r * Math.sin(a)]); sweep.push(rnd() < 0.35 ? (rnd() < 0.7 ? 1 : -1) * (0.2 + 1.2 * rnd()) : 0); }
    for (let i = 0; i < Math.floor(rnd() * 5); i++) { const a = 2 * PI * rnd(), r = 40 * rnd(); holes.push(rnd() < 0.7 ? circle(200 + r * Math.cos(a), 200 + r * Math.sin(a), 3 + 9 * rnd()) : flat([[196 + r, 190], [204 + r, 191], [203 + r, 199]])); }
    const p = make({ pts, sweep }, holes, 0.03); if (F.check(p)) continue;
    const m = whole(p); tried++;
    if (!m.closed || !near(m.volume, F.volume(p), 3e-4 * F.volume(p))) bad.push(['surface', c, m.volume / F.volume(p), m.closed]);
    F.sizes(p).forEach((s) => {
      const v = s.v * (0.7 + 0.8 * rnd()), r = F.change(p, s.key, v), keep = F.change(p, s.key, v, true); if (r.why) { if (typeof r.why !== 'string') bad.push(['why', c, s.key]); return; }
      set1++;
      const got = size(r.part, s.key), m2 = F.measure(F.surface(r.part));
      if (!near(got, v, 1e-6 * v)) bad.push(['size', c, s.key, got, v]);
      if (F.check(r.part) || !m2.closed || !(m2.volume > 0)) bad.push(['sound', c, s.key]);
      if (s.key !== 'd' && r.part.depth !== p.depth) bad.push(['depth', c, s.key]);
      if (/^[wh]|^s/.test(s.key)) r.part.holes.forEach((h, i) => { if (!near(F.box(h).w, F.box(p.holes[i]).w, 1e-9)) bad.push(['hole', c, s.key, i]); });
      if (keep.part && /^[whsabc]/.test(s.key) && !near(F.area(keep.part), F.area(p) * (v / s.v) ** 2, 1e-9)) bad.push(['keep', c, s.key]);
    });
  }
  ok(tried > 100 && set1 > 1000, 'enough shapes were tried', [tried, set1]);
  ok(bad.length === 0, 'all of them hold', bad.length + ' ' + JSON.stringify(bad.slice(0, 6)));

  // ---- from the test pictures: one known length gives the true sizes ----
  {
    const T = truth.flange, sc = P.scan(await pixels('flange')), o = sc.objects[0], turn = 3 * PI / 180;
    ok(o.rings.length === 4 && T.holes.length === 4, 'the holes of the plate are traced', o.rings.length);
    const sq = P.square(o.outline), p = F.fromPhoto(sq, o.rings.map((r) => P.turn(r, sq.turn.by, sq.turn.about)), 0.36 / 360);
    p.depth = 0.012;
    ok(near(sq.turn.by, -turn, 0.008), 'squaring up says how far it turned the outline, for the holes', sq.turn.by);
    ok(near(size(p, 'w'), 0.36, 0.004) && near(size(p, 'h'), 0.24, 0.004), 'a plate of 360 by 240 mm comes out within 4 mm', [size(p, 'w'), size(p, 'h')]);
    const near2 = (x, y) => p.holes.map((h, i) => ({ i, d: Math.hypot(F.middle(h)[0] - x, F.middle(h)[1] - y) })).sort((a, b) => a.d - b.d)[0];
    // the holes as drawn, before the picture was turned: middles from the lower left corner of the plate, and their sizes
    [[0.07, 0.18, 0.048, 0.048], [0.07, 0.06, 0.048, 0.048], [0.19, 0.12, 0.09, 0.09], [0.3, 0.12, 0.036, 0.096]].forEach((t, k) => {
      const h = near2(t[0], t[1]), b = F.box(p.holes[h.i]);
      ok(h.d < 0.003 && near(b.w, t[2], 0.0015) && near(b.h, t[3], 0.0015), 'hole ' + (k + 1) + ' sits within 3 mm of its place and has its size within 1.5 mm', JSON.stringify([h.d, b.w, b.h]));
    });
    const V = (0.36 * 0.24 - (4 - PI) * 0.0016 - 2 * PI * 0.024 * 0.024 - PI * 0.045 * 0.045 - (0.06 * 0.036 + PI * 0.018 * 0.018)) * 0.012;
    ok(F.check(p) === '' && near(F.volume(p), V, 0.012 * V), 'its volume lies within 1.2 % of the drawn plate', F.volume(p) / V);
    ok(F.measure(F.surface(p)).closed, 'and it is closed');
  }
  for (const name of ['plate', 'bracket', 'disc', 'slot', 'dshape', 'rounded', 'arch', 'gusset']) {
    const T = truth[name].objects[0], o = P.scan(await pixels(name)).objects[0], p = F.fromPhoto(o.outline, o.rings, 0.001); p.depth = 0.01;
    let A = 0; T.forEach((a, i) => { const b = T[(i + 1) % T.length]; A += (a[0] * b[1] - b[0] * a[1]) / 2; });
    if (name === 'dshape') A -= PI * 42 * 42;
    ok(F.check(p) === '' && F.measure(F.surface(p)).closed, name + ' in the photo becomes a closed model', F.check(p));
    ok(near(F.area(p) * 1e6, Math.abs(A), 0.025 * Math.abs(A)), name + ': its face lies within 2.5 % of the true area', F.area(p) * 1e6 / Math.abs(A));
  }
  // typed sizes put corners and holes on common lines: the front is still filled with no triangle upside down
  {
    const ring2 = (x, y, r) => ({ pts: [[x - r, y], [x + r, y]], sweep: [-PI, -PI] }), box4 = (x, y, a) => ({ pts: [[x, y], [x + a, y], [x + a, y - a], [x, y - a]], sweep: [0, 0, 0, 0] });
    const A = { v: 1, kind: 'extrude', unit: 'm', depth: 0.03, o: { pts: [[0.22, 0.06], [0.2, 0.12], [0.2, 0.2], [0.12, 0.16], [0.06, 0.16], [0, 0.16], [0.08, 0.08], [0.08, 0.06], [0.1, 0.02], [0.14, 0.04], [0.18, 0]], sweep: [0.295, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, holes: [box4(0.1, 0.12, 0.008), ring2(0.19, 0.09, 0.005), ring2(0.07, 0.13, 0.005)] };
    const B = { v: 1, kind: 'extrude', unit: 'm', depth: 0.03, o: { pts: [[0, 0], [0.3, 0], [0.3, 0.2], [0, 0.2]], sweep: [0, 0, 0, 0] }, holes: [] };
    for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) B.holes.push((i + j) % 2 ? ring2(0.05 + 0.05 * i, 0.05 + 0.05 * j, 0.01) : box4(0.04 + 0.05 * i, 0.06 + 0.05 * j, 0.02));
    for (const p of [A, B]) {
      const s = F.surface(p), X = s.X; let low = 0;
      s.face.forEach((f, i) => { if (f) return; const [a, b, c] = [0, 1, 2].map((k) => 3 * s.tri[3 * i + k]); low = Math.min(low, (X[b] - X[a]) * (X[c + 2] - X[a + 2]) - (X[b + 2] - X[a + 2]) * (X[c] - X[a])); });
      ok(F.check(p) === '' && low > -1e-10 && F.measure(s).closed, 'corners and holes in line, ' + p.holes.length + ' holes', low);
    }
    const C = { v: 1, kind: 'extrude', unit: 'm', depth: 0.03, o: { pts: [[0.16, 0.1], [0.18, 0.18], [0, 0.18], [0, 0]], sweep: [0, 0, 0, 0] }, holes: [box4(0.16, 0.14, 0.008)] };
    ok(/over the edge/.test(F.check(C)), 'a hole that just touches the edge is refused', F.check(C));
  }
  // how far an outline leans
  {
    const sq = (w, h, by) => P.turn({ pts: [[0, 0], [w, 0], [w, h], [0, h]], sweep: [0, 0, 0, 0] }, by, [3, 1]);
    ok([-0.25, -0.1, 0, 0.02, 0.2].every((a) => near(F.lean(sq(3, 1, a)), a, 1e-9)) && F.lean(sq(3, 1, 0.5)) === 0, 'a plate leans by the angle it was turned, up to 15 degrees');
    const slant = { pts: [[0, 0], [4, 0], [3.6, 2], [0, 2]], sweep: [0, 0, 0, 0] };
    ok(near(F.lean(slant), 0, 1e-12) && near(F.lean(P.turn(slant, 0.1, [0, 0])), 0.1, 1e-9), 'one slanted side does not make a level plate lean');
    ok(F.lean({ pts: [[0, 0], [2, 0], [2.5, 3], [0.5, 3]], sweep: [0, 0, 0, 0] }) === 0, 'nor do two long ones that no side stands square to');
    ok(near(F.lean(P.turn({ pts: [[0, 0], [3, 0], [3, 1], [0, 1]], sweep: [0, PI, 0, PI] }, 0.2, [0, 0])), 0.2, 1e-9), 'a slot leans by its two straight sides');
    ok(F.lean({ pts: [[0, 0], [1, 0]], sweep: [PI, PI] }) === 0 && F.lean({ pts: [[0, 0], [2, 0], [1, 1.7]], sweep: [0, 0, 0] }) === 0, 'a disc and an even triangle lean in no way');
  }
  // a hole that a busy picture does not show by itself, found from a tap
  {
    const W = 400, H = 300, d = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = 4 * (y * W + x), on = x >= 100 && x < 300 && y >= 80 && y < 220, hole = Math.hypot(x - 160, y - 150) < 25, mark = x >= 230 && x < 270 && y >= 130 && y < 170;
      const c = hole ? [40, 44, 50] : mark ? [200, 40, 40] : on ? [205, 225, 240] : (x + y) % 20 < 2 || (x - y + 400) % 20 < 2 ? [188, 203, 178] : [200, 215, 190];
      d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
    }
    const sc = P.scan({ data: d, width: W, height: H }), o = P.grow(sc, 130, 100), n = sc.objects.length, h = o && P.hole(sc, o.outline, 160, 150);
    ok(!!h && near(F.box({ pts: h.pts, sweep: h.sweep }).w, 50, 3), 'a tap in the hole of a busy picture gives the hole', h && JSON.stringify(h));
    ok(sc.objects.length === n, 'and adds nothing to the list of objects');
    ok(P.hole(sc, o.outline, 20, 20) === null && P.hole(sc, o.outline, 110, 90) === null, 'a tap outside the object, or on its plain face, gives none');
  }
  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('TEST CRASH', e); process.exit(2); });
