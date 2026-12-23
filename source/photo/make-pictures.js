// Draws the test pictures in pictures/ and writes truth.json beside them: the true outline of every object as a closed row of points.
// The pictures are made here, not taken from anywhere: flat shapes on a table, with uneven light, dark corners, soft shadows,
// blur, camera noise and JPEG compression. Run it again only to change the set; the tests read the saved files.
const fs = require('fs');
const path = require('path');
const { createCanvas } = require('../build/node_modules/@napi-rs/canvas');
const out = path.join(__dirname, 'pictures');
fs.mkdirSync(out, { recursive: true });

let seed = 12345;
function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
function gauss() { let s = 0; for (let i = 0; i < 6; i++) s += rnd(); return (s - 3) * 1.414; }

// ---- shapes: closed rows of points, y down ----
function rot(P, deg, c) { const a = deg * Math.PI / 180, co = Math.cos(a), si = Math.sin(a); return P.map((p) => [c[0] + co * (p[0] - c[0]) - si * (p[1] - c[1]), c[1] + si * (p[0] - c[0]) + co * (p[1] - c[1])]); }
function arc(c, r, a0, a1, n) { const P = []; for (let i = 0; i <= n; i++) { const a = (a0 + (a1 - a0) * i / n) * Math.PI / 180; P.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]); } return P; }
function rect(x, y, w, h) { return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]; }
function rounded(x, y, w, h, r) { return [].concat(arc([x + w - r, y + r], r, -90, 0, 12), arc([x + w - r, y + h - r], r, 0, 90, 12), arc([x + r, y + h - r], r, 90, 180, 12), arc([x + r, y + r], r, 180, 270, 12)); }
function slot(cx, cy, L, r) { return [].concat(arc([cx + L / 2, cy], r, -90, 90, 24), arc([cx - L / 2, cy], r, 90, 270, 24)); }
function circle(cx, cy, r) { return arc([cx, cy], r, 0, 360 - 360 / 96, 95); }

const W = 640, H = 480;
const PICS = [
  { name: 'plate', bg: [232, 229, 222], light: 0.16, vig: 0.12, noise: 5, blur: 1, expect: { objects: 1, sides: 4, arcs: 0 },
    objs: [{ col: [118, 124, 131], P: rot(rect(170, 150, 300, 170), 7, [320, 235]), shadow: 0.18 }] },
  { name: 'bracket', bg: [214, 196, 168], light: 0.2, vig: 0.15, noise: 6, blur: 1, expect: { objects: 1, sides: 6, arcs: 0 },
    objs: [{ col: [38, 58, 112], P: rot([[200, 90], [290, 90], [290, 300], [460, 300], [460, 390], [200, 390]], -5, [330, 240]), shadow: 0.3 }] },
  { name: 'disc', bg: [52, 56, 62], light: 0.1, vig: 0.2, noise: 6, blur: 1, expect: { objects: 1, circle: true },
    objs: [{ col: [205, 198, 180], P: circle(330, 235, 130), shadow: 0 }] },
  { name: 'slot', bg: [240, 240, 236], light: 0.18, vig: 0.1, noise: 5, blur: 1, expect: { objects: 1, sides: 4, arcs: 2 },
    objs: [{ col: [46, 122, 84], P: rot(slot(320, 240, 220, 75), 12, [320, 240]), shadow: 0.2 }] },
  { name: 'dshape', bg: [206, 208, 212], light: 0.15, vig: 0.12, noise: 5, blur: 1, expect: { objects: 1, sides: 4, arcs: 1, holes: 1 },
    objs: [{ col: [168, 52, 44], P: [].concat([[170, 140], [380, 140]], arc([380, 250], 110, -90, 90, 40), [[170, 360]]), hole: circle(380, 250, 42), shadow: 0.25 }] },
  { name: 'rounded', bg: [226, 222, 214], light: 0.12, vig: 0.1, noise: 5, blur: 1, expect: { objects: 1, sides: 8, arcs: 4 },
    objs: [{ col: [72, 76, 84], P: rot(rounded(150, 130, 340, 220, 60), -9, [320, 240]), shadow: 0.2 }] },
  { name: 'arch', bg: [236, 232, 224], light: 0.15, vig: 0.12, noise: 5, blur: 1, expect: { objects: 1, arcs: 2 },
    objs: [{ col: [92, 62, 44], P: [].concat([[180, 400], [180, 250]], arc([320, 250], 140, 180, 360, 48), [[460, 400], [390, 400], [390, 250]], arc([320, 250], 70, 0, -180, 32), [[250, 400]]), shadow: 0.2 }] },
  { name: 'two', bg: [238, 236, 230], light: 0.15, vig: 0.12, noise: 5, blur: 1, expect: { objects: 2 },
    objs: [{ col: [60, 64, 72], P: rot(rect(70, 150, 210, 150), -6, [175, 225]), shadow: 0.2 }, { col: [176, 118, 36], P: [[400, 330], [580, 330], [490, 150]], shadow: 0.2 }] },
  { name: 'three', bg: [222, 226, 230], light: 0.14, vig: 0.12, noise: 5, blur: 1, expect: { objects: 3, cut: 1 },
    objs: [{ col: [36, 92, 132], P: circle(170, 170, 85), shadow: 0.2 }, { col: [84, 88, 92], P: rot(rect(330, 90, 200, 110), 10, [430, 145]), shadow: 0.2 }, { col: [140, 48, 60], P: rect(250, 340, 240, 180), shadow: 0.15 }] },
  { name: 'skew', bg: [228, 224, 216], light: 0.22, vig: 0.18, noise: 7, blur: 2, expect: { objects: 1, sides: 4, arcs: 0 },
    objs: [{ col: [50, 54, 60], P: [[210, 150], [450, 140], [500, 360], [160, 350]], shadow: 0.25 }] },
  { name: 'faint', bg: [240, 239, 236], light: 0.1, vig: 0.08, noise: 4, blur: 1, expect: { objects: 1, sides: 4, arcs: 0, hard: true },
    objs: [{ col: [196, 198, 200], P: rot(rect(190, 150, 260, 180), 4, [320, 240]), shadow: 0.1 }] },
  { name: 'stripes', bg: [230, 226, 218], stripes: [150, 60, 60], light: 0.12, vig: 0.1, noise: 5, blur: 1, expect: { objects: 1, hard: true },
    objs: [{ col: [60, 64, 72], P: rot(rect(190, 150, 260, 180), 4, [320, 240]), shadow: 0.2 }] },
  // harder ones, added after the first set so that the pictures above stay as they were
  { name: 'gusset', bg: [182, 142, 98], grain: 0.1, light: 0.15, vig: 0.12, noise: 5, blur: 1, expect: { objects: 1, sides: 7, arcs: 1, hard: true },
    objs: [{ col: [150, 158, 166], P: rot([].concat([[220, 130], [470, 130], [470, 360]], arc([320, 360], 60, 0, -180, 24), [[170, 360], [170, 180]]), 6, [320, 245]), shadow: 0.25 }] },
  { name: 'desk', bg: [232, 230, 224], split: [96, 72, 52], light: 0.15, vig: 0.12, noise: 5, blur: 1, expect: { objects: 1, sides: 4, arcs: 0 },
    objs: [{ col: [38, 84, 150], P: rot(rect(200, 90, 240, 150), -8, [320, 165]), shadow: 0.2 }] },
  { name: 'deep', bg: [236, 234, 228], light: 0.15, vig: 0.12, noise: 5, blur: 1, expect: { objects: 1, sides: 4, arcs: 0, hard: true },
    objs: [{ col: [204, 162, 108], P: rot(rect(180, 140, 260, 170), 9, [310, 225]), shadow: 0.5, off: [18, 22] }] },
  { name: 'touch', bg: [234, 232, 226], light: 0.15, vig: 0.12, noise: 5, blur: 1, expect: { objects: 1, merged: true, hard: true },
    objs: [{ col: [60, 64, 72], P: rect(150, 160, 220, 160), shadow: 0.2 }, { col: [170, 60, 50], P: circle(410, 240, 90), shadow: 0.2 }] }
];
// wood grain: lighter and darker streaks that run across the picture
function grainAt(x, y) { return 0.55 * Math.sin(y * 0.33 + 3 * Math.sin(x * 0.011)) + 0.3 * Math.sin(y * 0.87 + 2 * Math.sin(x * 0.021 + 1)) + 0.15 * Math.sin(y * 1.9 + x * 0.05); }

function fillPath(g, P, hole) {
  g.beginPath(); P.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath();
  const all = !hole ? [] : typeof hole[0][0] === 'number' ? [hole] : hole;   // one hole, or a list of them
  all.forEach((q) => { for (let i = q.length - 1; i >= 0; i--) { if (i === q.length - 1) g.moveTo(q[i][0], q[i][1]); else g.lineTo(q[i][0], q[i][1]); } g.closePath(); });
  g.fill('evenodd');
}
function boxBlur(a, w, h, r) {
  const t = new Float32Array(a.length);
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) { let s = 0; for (let x = -r; x <= r; x++) s += a[y * w + Math.min(w - 1, Math.max(0, x))]; for (let x = 0; x < w; x++) { t[y * w + x] = s / (2 * r + 1); s += a[y * w + Math.min(w - 1, x + r + 1)] - a[y * w + Math.max(0, x - r)]; } }
    for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += t[Math.min(h - 1, Math.max(0, y)) * w + x]; for (let y = 0; y < h; y++) { a[y * w + x] = s / (2 * r + 1); s += t[Math.min(h - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x]; } }
  }
  return a;
}
function mask(P, hole, dx, dy) {
  const c = createCanvas(W, H), g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.fillStyle = '#fff'; g.translate(dx || 0, dy || 0); fillPath(g, P, hole);
  const d = g.getImageData(0, 0, W, H).data, m = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) m[i] = d[i * 4] / 255;
  return m;
}

const truth = {};
function picture(pic) {
  const R = new Float32Array(W * H), G = new Float32Array(W * H), B = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const q = y * W + x, on = pic.stripes && Math.floor((x + 0.6 * y) / 22) % 2 === 0;
    const c = pic.split && y > 330 + 0.2 * x ? pic.split : on ? pic.stripes : pic.bg, k = pic.grain ? 1 + pic.grain * grainAt(x, y) : 1;
    R[q] = c[0] * k; G[q] = c[1] * k; B[q] = c[2] * k;
  }
  pic.objs.forEach((o) => {   // shadows first, then the objects on top
    if (!o.shadow) return;
    const off = o.off || [9, 11], s = boxBlur(mask(o.P, null, off[0], off[1]), W, H, 5);
    for (let q = 0; q < W * H; q++) { const k = 1 - o.shadow * s[q]; R[q] *= k; G[q] *= k; B[q] *= k; }
  });
  pic.objs.forEach((o) => {
    const m = mask(o.P, o.hole);
    for (let q = 0; q < W * H; q++) { const a = m[q]; R[q] += a * (o.col[0] - R[q]); G[q] += a * (o.col[1] - G[q]); B[q] += a * (o.col[2] - B[q]); }
  });
  [R, G, B].forEach((ch) => { if (pic.blur) boxBlur(ch, W, H, pic.blur); });
  const c = createCanvas(W, H), g = c.getContext('2d'), id = g.createImageData(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const q = y * W + x, u = x / W - 0.5, v = y / H - 0.5;
    const k = (1 + pic.light * (u * 1.2 - v * 0.8)) * (1 - pic.vig * 4 * (u * u + v * v));   // light from one side, darker corners
    id.data[q * 4] = Math.max(0, Math.min(255, R[q] * k + pic.noise * gauss()));
    id.data[q * 4 + 1] = Math.max(0, Math.min(255, G[q] * k + pic.noise * gauss()));
    id.data[q * 4 + 2] = Math.max(0, Math.min(255, B[q] * k + pic.noise * gauss()));
    id.data[q * 4 + 3] = 255;
  }
  g.putImageData(id, 0, 0);
  fs.writeFileSync(path.join(out, pic.name + '.jpg'), c.toBuffer('image/jpeg', 84));
  truth[pic.name] = { width: W, height: H, expect: pic.expect, objects: pic.objs.map((o) => o.P.map((p) => [+p[0].toFixed(2), +p[1].toFixed(2)])) };
  if (pic.expect.rings) truth[pic.name].holes = pic.objs[0].hole.map((q) => q.map((p) => [+p[0].toFixed(2), +p[1].toFixed(2)]));
}
PICS.forEach(picture);

// ---- a busy picture: a two-part mug on a wooden table in a room, shaded like a round body, with a pale lid against a pale wall ----
(function () {
  const body = [[250, 170], [410, 170], [410, 330], [392, 365], [268, 365], [250, 330]];
  const base = [[266, 365], [394, 365], [392, 395], [370, 410], [290, 410], [268, 395]];
  const both = [[250, 170], [410, 170], [410, 330], [392, 365], [394, 365], [392, 395], [370, 410], [290, 410], [268, 395], [266, 365], [268, 365], [250, 330]];
  const R = new Float32Array(W * H), G = new Float32Array(W * H), B = new Float32Array(W * H);
  const put = (m, f) => { for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const q = y * W + x, a = m[q]; if (!a) continue; const c = f(x, y); R[q] += a * (c[0] - R[q]); G[q] += a * (c[1] - G[q]); B[q] += a * (c[2] - B[q]); } };
  const all = new Float32Array(W * H).fill(1);
  put(all, (x, y) => { if (y < 255 + 0.05 * x) return [212, 210, 205]; const k = 1 + 0.28 * grainAt(x, y); return [140 * k, 92 * k, 50 * k]; });
  put(mask(rect(470, 0, 170, 232)), (x, y) => (Math.floor(x / 34) + Math.floor(y / 46)) % 3 ? [58, 60, 66] : [120, 124, 122]);   // a doorway with shelves behind it
  put(mask(rect(60, 150, 110, 108)), () => [34, 34, 38]);                                                                          // a stool
  put(mask(rect(82, 108, 66, 42)), () => [236, 236, 230]);                                                                         // a box on it
  put(mask(rot(rect(150, 96, 120, 5), 24, [150, 96])), () => [150, 150, 148]);                                                    // a cable
  put(mask([[0, 268], [150, 262], [128, 480], [0, 480]]), (x, y) => (Math.hypot(x - 70, y - 380) < 26 ? [236, 190, 90] : [238, 235, 200]));   // a mat with a print
  put(mask(rot(rect(540, 300, 130, 110), 14, [600, 350])), () => [40, 110, 190]);                                                  // a pack on the table
  put(mask(rect(244, 138, 172, 32)), (x, y) => (y > 160 ? [196, 196, 190] : [236, 236, 230]));                                    // the lid
  put(mask(rect(322, 80, 16, 58)), () => [226, 229, 232]);                                                                         // the straw
  put(mask(body), (x) => { const k = 0.72 + 0.45 * Math.exp(-Math.pow((x - 318) / 60, 2)); return [200 * k, 180 * k, 30 + 40 * Math.min(1, Math.abs(x - 330) / 80)]; });
  put(mask(base), (x) => { const k = 0.5 + 0.6 * Math.exp(-Math.pow((x - 350) / 50, 2)); return [215 * k, 95 * k, 15 * k]; });
  [R, G, B].forEach((ch) => boxBlur(ch, W, H, 1));
  const c = createCanvas(W, H), g = c.getContext('2d'), id = g.createImageData(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const q = y * W + x, u = x / W - 0.5, v = y / H - 0.5, k = (1 + 0.12 * (u * 1.2 - v * 0.8)) * (1 - 0.1 * 4 * (u * u + v * v));
    id.data[q * 4] = Math.max(0, Math.min(255, R[q] * k + 5 * gauss()));
    id.data[q * 4 + 1] = Math.max(0, Math.min(255, G[q] * k + 5 * gauss()));
    id.data[q * 4 + 2] = Math.max(0, Math.min(255, B[q] * k + 5 * gauss()));
    id.data[q * 4 + 3] = 255;
  }
  g.putImageData(id, 0, 0);
  fs.writeFileSync(path.join(out, 'room.jpg'), c.toBuffer('image/jpeg', 84));
  truth.room = { width: W, height: H, expect: { busy: true }, objects: [body, base, both] };
})();

// ---- drawn last, so that the pictures above stay as they were: a plate with rounded corners, three round holes and a slot ----
picture({ name: 'flange', bg: [228, 225, 218], light: 0.15, vig: 0.12, noise: 5, blur: 1, expect: { objects: 1, sides: 8, holes: 4, rings: true },
  objs: [{ col: [66, 82, 104], P: rot(rounded(140, 120, 360, 240, 40), 3, [320, 240]), hole: [circle(210, 180, 24), circle(210, 300, 24), circle(330, 240, 45), rot(slot(440, 240, 60, 18), 90, [440, 240])].map((q) => rot(q, 3, [320, 240])), shadow: 0.2 }] });
fs.writeFileSync(path.join(out, 'truth.json'), JSON.stringify(truth));
console.log('wrote', PICS.length + 2, 'pictures');
