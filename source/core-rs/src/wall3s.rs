//! The brick for thin walls: eight nodes with three movements each and no turns, for one layer of cells through a plate or a shell.
//! Nodes 0 to 3 lie on one face of the wall and 4 to 7 on the other, each above its partner, so the third of the element's own
//! directions (z below) runs through the thickness.
//!
//! The strains are taken along the element's own lines: with G_i = dX/dxi_i, e_ij = (G_i . du/dxi_j + G_j . du/dxi_i) / 2. A plain
//! brick is far too stiff in a thin curved wall, for three reasons, each with its own cure:
//!   - it cannot bend without shearing. The shear across the thickness is taken at the middles of the sides on the middle surface
//!     (along the line square to the middle surface, see `upright`) and spread from there:  2 e_xz = (1 - y)/2 [2 e_xz](0,-1,0) + (1 + y)/2 [2 e_xz](0,1,0),
//!                             2 e_yz = (1 - x)/2 [2 e_yz](-1,0,0) + (1 + x)/2 [2 e_yz](1,0,0).
//!   - round a curve its two faces are of different lengths, so bending seems to stretch it through the thickness. That strain is taken
//!     at the four corners of the middle surface:  e_zz = sum N_a(x, y) [e_zz](x_a, y_a, 0).
//!   - the thickness cannot answer to bending with a strain that changes sign from face to face, and a side cannot curve in its
//!     own plane. Eight strains of the element's own are added,  e* = (j0 / j) F [m] a,  with
//!         e*_xx: x      e*_yy: y      2 e*_xy: x, y      e*_zz: z, x z, y z, x y z,
//!     where j is the determinant of dX/dxi, j0 its value at the centre, and F carries the strain from the centre's lines to those of
//!     the point. Each adds up to nothing over the element, so a constant stress does no work on them, and they are taken out of the
//!     element before it is used:  K = Kuu - Kua inv(Kaa) Kua'.
//! The law of the material along the same lines, with g^ij = G^i . G^j:  C^ijkl = lambda g^ij g^kl + mu (g^ik g^jl + g^il g^jk).
use crate::dense::{chol, chol_solve};

const SG: [[f64; 3]; 8] = [[-1., -1., -1.], [1., -1., -1.], [1., 1., -1.], [-1., 1., -1.], [-1., -1., 1.], [1., -1., 1.], [1., 1., 1.], [-1., 1., 1.]];
/// strains of the element's own
const OWN: usize = 8;
/// the two directions of each of the six strains: xx yy zz xy yz xz
const IJ: [(usize, usize); 6] = [(0, 0), (1, 1), (2, 2), (0, 1), (1, 2), (0, 2)];

type V3 = [f64; 3];
#[inline(always)] fn dot(a: &V3, b: &V3) -> f64 { a[0] * b[0] + a[1] * b[1] + a[2] * b[2] }

/// The slopes of the eight shape functions along the element's lines at p, and the lines themselves.
struct At { d: [[f64; 8]; 3], g: [V3; 3] }
fn at(p: V3, x: &[f64]) -> At {
    let mut d = [[0.0; 8]; 3]; let mut g = [[0.0; 3]; 3];
    for i in 0..8 {
        let (a, b, c) = (1.0 + SG[i][0] * p[0], 1.0 + SG[i][1] * p[1], 1.0 + SG[i][2] * p[2]);
        d[0][i] = 0.125 * SG[i][0] * b * c; d[1][i] = 0.125 * SG[i][1] * a * c; d[2][i] = 0.125 * SG[i][2] * a * b;
        for k in 0..3 { for h in 0..3 { g[k][h] += d[k][i] * x[3 * i + h]; } }
    }
    At { d, g }
}
/// The determinant of the three lines, and the lines that go with them (G^i . G_j = 1 when i = j, else 0).
fn duals(g: &[V3; 3]) -> (f64, [V3; 3]) {
    let cr = |a: &V3, b: &V3| [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    let mut u = [cr(&g[1], &g[2]), cr(&g[2], &g[0]), cr(&g[0], &g[1])]; let j = dot(&g[0], &u[0]);
    for r in u.iter_mut() { for v in r.iter_mut() { *v /= j; } }
    (j, u)
}
type Row = [f64; 24];
/// The strain between lines a and b as a row over the 24 movements (twice the strain when a and b differ).
#[inline] fn row(s: &At, a: usize, b: usize) -> Row {
    let mut r = [0.0; 24];
    if a == b { for i in 0..8 { for c in 0..3 { r[3 * i + c] = s.d[a][i] * s.g[a][c]; } } }
    else { for i in 0..8 { for c in 0..3 { r[3 * i + c] = s.d[a][i] * s.g[b][c] + s.d[b][i] * s.g[a][c]; } } }
    r
}
/// The line across the wall made square to its middle surface: G_z = c1 G_x + c2 G_y + g, g square to both. Gives g, c1 and c2. A cell on a corner between two walls has
/// sides that slant, as a mitre does; measured along such a side, a wall that only bends seems to shear, so the strains across the wall are taken along g.
fn upright(g: &[V3; 3]) -> (V3, f64, f64) {
    let (a, b, d) = (dot(&g[0], &g[0]), dot(&g[0], &g[1]), dot(&g[1], &g[1])); let (p, q) = (dot(&g[0], &g[2]), dot(&g[1], &g[2])); let det = a * d - b * b;
    let (c1, c2) = if det > 1e-12 * (a + d) * (a + d) { ((p * d - q * b) / det, (a * q - b * p) / det) } else if a > d { (p / a, 0.0) } else { (0.0, q / d) };   // where two corners are one, one of the lines has no length
    ([g[2][0] - c1 * g[0][0] - c2 * g[1][0], g[2][1] - c1 * g[0][1] - c2 * g[1][1], g[2][2] - c1 * g[0][2] - c2 * g[1][2]], c1, c2)
}
/// The shears of a place along the upright line, twice xz and twice yz.
fn shears(s: &At) -> [Row; 2] {
    let (_, c1, c2) = upright(&s.g); let (xx, yy, xy, yz, xz) = (row(s, 0, 0), row(s, 1, 1), row(s, 0, 1), row(s, 1, 2), row(s, 0, 2)); let mut o = [[0.0; 24]; 2];
    for i in 0..24 { o[0][i] = xz[i] - 2.0 * c1 * xx[i] - c2 * xy[i]; o[1][i] = yz[i] - c1 * xy[i] - 2.0 * c2 * yy[i]; } o
}
/// The strain along the upright line at a corner of the middle surface, with the shears there taken from the sides beside it:
/// zz along the slanted line is that along the upright one with c1 xz + c2 yz and c1 c1 xx + c2 c2 yy + c1 c2 xy, all along it, on top.
fn thick(s: &At, xz: &Row, yz: &Row) -> Row {
    let (_, c1, c2) = upright(&s.g); let (xx, yy, zz, xy) = (row(s, 0, 0), row(s, 1, 1), row(s, 2, 2), row(s, 0, 1)); let mut o = [0.0; 24];
    for i in 0..24 { o[i] = zz[i] - c1 * xz[i] - c2 * yz[i] - c1 * c1 * xx[i] - c2 * c2 * yy[i] - c1 * c2 * xy[i]; } o
}
/// The rows taken at chosen places of the middle surface: the shear xz at the middles of the sides y = -1 and 1, yz at x = -1 and 1, zz at the corners.
struct Tied { xz: [Row; 2], yz: [Row; 2], zz: [Row; 4] }
fn tied(x: &[f64]) -> Tied {
    let r = |a: f64, b: f64, i: usize| shears(&at([a, b, 0.0], x))[i]; let (xz, yz) = ([r(0.0, -1.0, 0), r(0.0, 1.0, 0)], [r(-1.0, 0.0, 1), r(1.0, 0.0, 1)]);
    let c = |a: f64, b: f64, i: usize, j: usize| thick(&at([a, b, 0.0], x), &xz[i], &yz[j]); let zz = [c(-1.0, -1.0, 0, 0), c(1.0, -1.0, 0, 1), c(1.0, 1.0, 1, 1), c(-1.0, 1.0, 1, 0)]; Tied { xz, yz, zz }
}
/// The lines of a place with the third one upright.
fn stand(mut s: At) -> At { let (g, _, _) = upright(&s.g); s.g[2] = g; s }
/// The six strains at p over the 24 movements.
fn strains(p: V3, s: &At, t: &Tied) -> [Row; 6] {
    let (x, y) = (p[0], p[1]); let mut b = [row(s, 0, 0), row(s, 1, 1), [0.0; 24], row(s, 0, 1), [0.0; 24], [0.0; 24]];
    let w = [0.25 * (1.0 - x) * (1.0 - y), 0.25 * (1.0 + x) * (1.0 - y), 0.25 * (1.0 + x) * (1.0 + y), 0.25 * (1.0 - x) * (1.0 + y)];
    for i in 0..24 {
        b[2][i] = w[0] * t.zz[0][i] + w[1] * t.zz[1][i] + w[2] * t.zz[2][i] + w[3] * t.zz[3][i];
        b[4][i] = 0.5 * ((1.0 - x) * t.yz[0][i] + (1.0 + x) * t.yz[1][i]);
        b[5][i] = 0.5 * ((1.0 - y) * t.xz[0][i] + (1.0 + y) * t.xz[1][i]);
    }
    b
}
/// The eight strains of the element's own at p, over their eight sizes. u0: the lines that go with the centre's.
fn own(p: V3, s: &At, u0: &[V3; 3], q: f64) -> [[f64; OWN]; 6] {
    // f[i][k] = G_i . G0^k carries the strain (k, l) of the centre to (i, j) here: e_ij = f_ik f_jl e0_kl
    let mut f = [[0.0; 3]; 3]; for i in 0..3 { for k in 0..3 { f[i][k] = dot(&s.g[i], &u0[k]); } }
    let (x, y, z) = (p[0], p[1], p[2]);
    let m: [(usize, f64); OWN] = [(0, x), (1, y), (3, x), (3, y), (2, z), (2, x * z), (2, y * z), (2, x * y * z)];
    let mut out = [[0.0; OWN]; 6];
    for (c, &(kl, v)) in m.iter().enumerate() {
        let (k, l) = IJ[kl]; let v = v * q;
        for (r, &(i, j)) in IJ.iter().enumerate() {
            // a shear is held as twice the strain: half of it comes in from each side
            let e = if k == l { f[i][k] * f[j][k] } else { 0.5 * (f[i][k] * f[j][l] + f[i][l] * f[j][k]) };
            out[r][c] = v * if i == j { e } else { 2.0 * e };
        }
    }
    out
}
/// The law of the material along the element's lines, times w.
fn law(u: &[V3; 3], l: f64, mu: f64, w: f64) -> [[f64; 6]; 6] {
    let mut g = [[0.0; 3]; 3]; for i in 0..3 { for j in 0..3 { g[i][j] = dot(&u[i], &u[j]); } }
    let mut c = [[0.0; 6]; 6];
    for (r, &(i, j)) in IJ.iter().enumerate() { for (h, &(k, m)) in IJ.iter().enumerate() { c[r][h] = w * (l * g[i][j] * g[k][m] + mu * (g[i][k] * g[j][m] + g[i][m] * g[j][k])); } }
    c
}
fn lame(e: f64, nu: f64) -> (f64, f64) { (e * nu / ((1.0 + nu) * (1.0 - 2.0 * nu)), e / (2.0 * (1.0 + nu))) }

/// Kua (24 rows of OWN) and Kaa, the parts that the element's own strains bring in, with Kuu added into `k` when it is given (upper half).
fn sums(x: &[f64], e: f64, nu: f64, mut k: Option<&mut [f64]>, kua: &mut [[f64; OWN]; 24], kaa: &mut [f64]) -> f64 {
    let (l, mu) = lame(e, nu); let gp = 1.0 / 3f64.sqrt(); let t = tied(x);
    let (j0, u0) = duals(&stand(at([0.0; 3], x)).g); let mut vol = 0.0;
    for sg in &SG {
        let p = [sg[0] * gp, sg[1] * gp, sg[2] * gp]; let s = stand(at(p, x)); let (j, u) = duals(&s.g);
        if !(j > 0.0) { return -1.0; }
        vol += j; let c = law(&u, l, mu, j); let b = strains(p, &s, &t); let m = own(p, &s, &u0, j0 / j);
        let mut cb = [[0.0f64; 24]; 6]; let mut cm = [[0.0f64; OWN]; 6];
        for r in 0..6 { for h in 0..6 { let v = c[r][h]; for i in 0..24 { cb[r][i] += v * b[h][i]; } for i in 0..OWN { cm[r][i] += v * m[h][i]; } } }
        if let Some(k) = k.as_mut() {
            for i in 0..24 { let row = &mut k[i * 24..i * 24 + 24]; for r in 0..6 { let v = b[r][i]; let cr = &cb[r]; for h in i..24 { row[h] += v * cr[h]; } } }
        }
        for i in 0..24 { for r in 0..6 { let v = b[r][i]; for h in 0..OWN { kua[i][h] += v * cm[r][h]; } } }
        for i in 0..OWN { for r in 0..6 { let v = m[r][i]; for h in 0..OWN { kaa[i * OWN + h] += v * cm[r][h]; } } }
    }
    vol
}
/// The stiffness (24 x 24, row by row) into `k`. Returns the volume, below zero for an element too badly shaped to use.
pub fn wall_k(x: &[f64], e: f64, nu: f64, k: &mut [f64]) -> f64 {
    let k = &mut k[..576]; k.fill(0.0); let mut kua = [[0.0; OWN]; 24]; let mut kaa = [0.0; OWN * OWN];
    let vol = sums(x, e, nu, Some(k), &mut kua, &mut kaa);
    if !(vol > 0.0) || !chol(&mut kaa, OWN) { return -1.0; }
    // with Kaa = L L' and Y = Kua L'^-1:  K = Kuu - Y Y'
    for y in kua.iter_mut() { for h in 0..OWN { let mut v = y[h]; for q in 0..h { v -= kaa[h * OWN + q] * y[q]; } y[h] = v / kaa[h * OWN + h]; } }
    for i in 0..24 { for j in i..24 { let mut v = k[i * 24 + j]; for h in 0..OWN { v -= kua[i][h] * kua[j][h]; } k[i * 24 + j] = v; k[j * 24 + i] = v; } }
    vol
}
/// The six stresses (xx yy zz xy yz zx, the model's axes) at the middle of the element's two faces and at its centre: first those of the
/// face of nodes 0 to 3, then of nodes 4 to 7, then the centre's.
pub fn wall_stress(x: &[f64], ue: &[f64], e: f64, nu: f64) -> [[f64; 6]; 3] {
    let mut kua = [[0.0; OWN]; 24]; let mut kaa = [0.0; OWN * OWN]; let mut out = [[0.0; 6]; 3];
    if !(sums(x, e, nu, None, &mut kua, &mut kaa) > 0.0) || !chol(&mut kaa, OWN) { return out; }
    let mut a = [0.0; OWN]; for i in 0..24 { for h in 0..OWN { a[h] -= kua[i][h] * ue[i]; } }
    chol_solve(&kaa, OWN, &mut a, 0, 1);
    let (l, mu) = lame(e, nu); let t = tied(x); let (j0, u0) = duals(&stand(at([0.0; 3], x)).g);
    for (o, z) in [-1.0, 1.0, 0.0].iter().enumerate() {
        let p = [0.0, 0.0, *z]; let s = stand(at(p, x)); let (j, u) = duals(&s.g); let c = law(&u, l, mu, 1.0);
        let b = strains(p, &s, &t); let m = own(p, &s, &u0, j0 / j); let mut ev = [0.0; 6];
        for r in 0..6 { for i in 0..24 { ev[r] += b[r][i] * ue[i]; } for h in 0..OWN { ev[r] += m[r][h] * a[h]; } }
        let mut sv = [0.0; 6]; for r in 0..6 { for h in 0..6 { sv[r] += c[r][h] * ev[h]; } }
        // back to the model's axes: sigma = sum s^ij G_i G_j'
        const OUT: [(usize, usize); 6] = [(0, 0), (1, 1), (2, 2), (0, 1), (1, 2), (2, 0)];
        for (q, &(c1, c2)) in OUT.iter().enumerate() {
            for (r, &(i, k)) in IJ.iter().enumerate() { let v = s.g[i][c1] * s.g[k][c2]; out[o][q] += sv[r] * if i == k { v } else { v + s.g[k][c1] * s.g[i][c2] }; }
        }
    }
    out
}

/* ---------- layered walls ----------
   The same cell with a laminate in place of one material. The strains along the wall are split into those of its middle and their change across it,
       e0 = (e(z = 1) + e(z = -1)) / 2,   k = (e(z = 1) - e(z = -1)) / h,
   with h the distance between the faces, and answer by the laminate's tables, N = A e0 + B k and M = B e0 + D k, about the middle of the wall; the taken shears
   answer by its two shear stiffnesses, and the thickness keeps nearly its length, as it does in a layered shell. Four membrane strains of the cell's own let its sides curve in their plane. */
use crate::lam3s::Lam;
/// At one place over the wall: the rows of the three strains of the middle, of their three changes across the wall, of the two shears and of the strain through the thickness over
/// the 24 movements, in the laminate's own axes (1 along its `dir`, 2 across it, 3 outwards); the four strains of the cell's own; and the area the place stands for.
struct Lay { e: [Row; 3], k: [Row; 3], g: [Row; 2], z: Row, own: [[f64; 4]; 3], w: f64 }
fn lay(x: &[f64], l: &Lam, t: &Tied, p: [f64; 2], c0: &(f64, [V3; 3])) -> Option<Lay> {
    let m = at([p[0], p[1], 0.0], x); let cr = |a: &V3, b: &V3| [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    let n = cr(&m.g[0], &m.g[1]); let w = dot(&n, &n).sqrt(); if !(w > 0.0) { return None; } let n = [n[0] / w, n[1] / w, n[2] / w]; let h = 2.0 * dot(&m.g[2], &n); if !(h > 0.0) { return None; }
    let mut a1 = l.dir; let d = dot(&a1, &n); for c in 0..3 { a1[c] -= d * n[c]; } let mut q = dot(&a1, &a1).sqrt(); if !(q > 1e-9) { a1 = m.g[0]; q = dot(&a1, &a1).sqrt(); } for v in a1.iter_mut() { *v /= q; } let a2 = cr(&n, &a1);
    // strains along the element's lines to the laminate's axes: e_ab = sum e_ij (G^i . a)(G^j . b)
    let turn = |s: &At| -> Option<[Row; 3]> { let (j, u) = duals(&s.g); if !(j > 0.0) { return None; } let (c, d) = ([dot(&u[0], &a1), dot(&u[1], &a1)], [dot(&u[0], &a2), dot(&u[1], &a2)]); let r = [row(s, 0, 0), row(s, 1, 1), row(s, 0, 1)]; let mut o = [[0.0; 24]; 3];
        for i in 0..24 { let (x, y, z) = (r[0][i], r[1][i], r[2][i]); o[0][i] = x * c[0] * c[0] + y * c[1] * c[1] + z * c[0] * c[1]; o[1][i] = x * d[0] * d[0] + y * d[1] * d[1] + z * d[0] * d[1]; o[2][i] = 2.0 * (x * c[0] * d[0] + y * c[1] * d[1]) + z * (c[0] * d[1] + c[1] * d[0]); } Some(o) };
    let (hi, lo) = (turn(&at([p[0], p[1], 1.0], x))?, turn(&at([p[0], p[1], -1.0], x))?); let m = stand(m); let (_, u) = duals(&m.g); let (px, py) = (p[0], p[1]);
    let mut o = Lay { e: [[0.0; 24]; 3], k: [[0.0; 24]; 3], g: [[0.0; 24]; 2], z: [0.0; 24], own: [[0.0; 4]; 3], w }; let ws = [0.25 * (1.0 - px) * (1.0 - py), 0.25 * (1.0 + px) * (1.0 - py), 0.25 * (1.0 + px) * (1.0 + py), 0.25 * (1.0 - px) * (1.0 + py)]; let un = dot(&u[2], &n);
    for i in 0..24 {
        for r in 0..3 { o.e[r][i] = 0.5 * (hi[r][i] + lo[r][i]); o.k[r][i] = (hi[r][i] - lo[r][i]) / h; }
        let xz = 0.5 * ((1.0 - py) * t.xz[0][i] + (1.0 + py) * t.xz[1][i]); let yz = 0.5 * ((1.0 - px) * t.yz[0][i] + (1.0 + px) * t.yz[1][i]);
        o.g[0][i] = un * (xz * dot(&u[0], &a1) + yz * dot(&u[1], &a1)); o.g[1][i] = un * (xz * dot(&u[0], &a2) + yz * dot(&u[1], &a2)); o.z[i] = un * un * (0..4).map(|q| ws[q] * t.zz[q][i]).sum::<f64>();
    }
    let f = c0.0 / w; let (c, d) = ([dot(&c0.1[0], &a1), dot(&c0.1[1], &a1)], [dot(&c0.1[0], &a2), dot(&c0.1[1], &a2)]);
    let put = |i: usize, xx: f64, yy: f64, xy: f64, o: &mut Lay| { o.own[0][i] = f * (xx * c[0] * c[0] + yy * c[1] * c[1] + xy * c[0] * c[1]); o.own[1][i] = f * (xx * d[0] * d[0] + yy * d[1] * d[1] + xy * d[0] * d[1]); o.own[2][i] = f * (2.0 * (xx * c[0] * d[0] + yy * c[1] * d[1]) + xy * (c[0] * d[1] + c[1] * d[0])); };
    put(0, px, 0.0, 0.0, &mut o); put(1, 0.0, py, 0.0, &mut o); put(2, 0.0, 0.0, px, &mut o); put(3, 0.0, 0.0, py, &mut o); Some(o)
}
/// The area of the middle at the centre of the cell and its lines there, that its own strains are carried from.
fn heart(x: &[f64]) -> Option<(f64, [V3; 3])> { let s = at([0.0; 3], x); let (j, u) = duals(&s.g); if !(j > 0.0) { return None; } let n = [s.g[0][1] * s.g[1][2] - s.g[0][2] * s.g[1][1], s.g[0][2] * s.g[1][0] - s.g[0][0] * s.g[1][2], s.g[0][0] * s.g[1][1] - s.g[0][1] * s.g[1][0]]; Some((dot(&n, &n).sqrt(), u)) }
/// Forces and moments of the laminate over the 24 movements at a place, times the area it stands for.
fn answer(l: &Lam, q: &Lay) -> ([Row; 3], [Row; 3]) {
    let mut n = [[0.0; 24]; 3]; let mut m = [[0.0; 24]; 3];
    for i in 0..24 { let (e, k) = ([q.e[0][i], q.e[1][i], q.e[2][i]], [q.k[0][i], q.k[1][i], q.k[2][i]]); let t = |v: &[f64; 4], s: &[f64; 3]| [v[0] * s[0] + v[1] * s[1], v[1] * s[0] + v[2] * s[1], v[3] * s[2]]; let (a, b, c, d) = (t(&l.a, &e), t(&l.b, &k), t(&l.b, &e), t(&l.d, &k)); for r in 0..3 { n[r][i] = q.w * (a[r] + b[r]); m[r][i] = q.w * (c[r] + d[r]); } }
    (n, m)
}
/// What the cell's own strains bring in: their table with the movements, and with themselves.
fn four(l: &Lam, q: &Lay, n: &[Row; 3], kua: &mut [[f64; 4]; 24], kaa: &mut [f64; 16]) {
    for h in 0..4 { let e = [q.own[0][h], q.own[1][h], q.own[2][h]]; let a = [l.a[0] * e[0] + l.a[1] * e[1], l.a[1] * e[0] + l.a[2] * e[1], l.a[3] * e[2]]; for i in 0..24 { kua[i][h] += n[0][i] * e[0] + n[1][i] * e[1] + n[2][i] * e[2]; } for g in 0..4 { kaa[h * 4 + g] += q.w * (a[0] * q.own[0][g] + a[1] * q.own[1][g] + a[2] * q.own[2][g]); } }
}
const FOUR: [[f64; 2]; 4] = [[-0.5773502691896257, -0.5773502691896257], [0.5773502691896257, -0.5773502691896257], [0.5773502691896257, 0.5773502691896257], [-0.5773502691896257, 0.5773502691896257]];
/// The stiffness of a layered wall into `k`. False for one too badly shaped to use.
pub fn lam_wall(x: &[f64], l: &Lam, k: &mut [f64]) -> bool {
    let k = &mut k[..576]; k.fill(0.0); let t = tied(x); let c0 = match heart(x) { Some(c) => c, None => return false }; let mut kua = [[0.0; 4]; 24]; let mut kaa = [0.0; 16];
    for p in FOUR {
        let q = match lay(x, l, &t, p, &c0) { Some(q) => q, None => return false }; let (n, m) = answer(l, &q); let (s1, s2, sz) = (q.w * l.s[0], q.w * l.s[1], q.w * 0.5 * (l.a[0] + l.a[2]));
        for i in 0..24 { for j in i..24 { let mut v = q.g[0][i] * s1 * q.g[0][j] + q.g[1][i] * s2 * q.g[1][j] + q.z[i] * sz * q.z[j]; for r in 0..3 { v += q.e[r][i] * n[r][j] + q.k[r][i] * m[r][j]; } k[i * 24 + j] += v; } }
        four(l, &q, &n, &mut kua, &mut kaa);
    }
    if !chol(&mut kaa, 4) { return false; }
    for y in kua.iter_mut() { for h in 0..4 { let mut v = y[h]; for q in 0..h { v -= kaa[h * 4 + q] * y[q]; } y[h] = v / kaa[h * 5]; } }
    for i in 0..24 { for j in i..24 { let mut v = k[i * 24 + j]; for h in 0..4 { v -= kua[i][h] * kua[j][h]; } k[i * 24 + j] = v; k[j * 24 + i] = v; } } true
}
/// The three forces and three moments (11, 22, 12) of a layered wall at its centre, about its middle and in the laminate's own axes.
pub fn lam_forces(x: &[f64], ue: &[f64], l: &Lam) -> [f64; 6] {
    let t = tied(x); let mut o = [0.0; 6]; let c0 = match heart(x) { Some(c) => c, None => return o };
    if let Some(q) = lay(x, l, &t, [0.0; 2], &c0) { let (n, m) = answer(l, &q); for i in 0..24 { for r in 0..3 { o[r] += n[r][i] * ue[i] / q.w; o[3 + r] += m[r][i] * ue[i] / q.w; } } } o   // its own strains are nothing at the centre
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::dense::jacobi;
    use crate::elem3s::{sh8, solid_d};
    const E: f64 = 200e9;
    /// A cell on four corners of a middle surface, half a thickness out along each corner's own direction.
    fn cell(mid: [V3; 4], dir: [V3; 4], t: f64) -> Vec<f64> {
        let mut x = Vec::new();
        for s in [-0.5, 0.5] { for a in 0..4 { let n = dot(&dir[a], &dir[a]).sqrt(); for c in 0..3 { x.push(mid[a][c] + s * t * dir[a][c] / n); } } }
        x
    }
    fn flat(t: f64) -> Vec<f64> { let z = [0.0, 0.0, 1.0]; cell([[0.0, 0.0, 0.0], [2.0, 0.1, 0.0], [1.7, 1.3, 0.0], [0.2, 0.9, 0.0]], [z; 4], t) }
    fn round(t: f64) -> Vec<f64> {   // a piece of a round wall
        let p = |a: f64, z: f64| [6.25 * a.cos(), 6.25 * a.sin(), z]; let d = |a: f64| [a.cos(), a.sin(), 0.0]; let a = 0.13;
        cell([p(0.0, 0.0), p(a, 0.0), p(a, 0.8), p(0.0, 0.8)], [d(0.0), d(a), d(a), d(0.0)], t)
    }
    fn bent(t: f64) -> Vec<f64> {   // corners off one plane, directions that differ, as on a twisted wall
        cell([[0.0, 0.0, 0.0], [1.0, 0.1, 0.05], [1.1, 0.9, -0.04], [-0.1, 1.0, 0.03]], [[0.05, 0.0, 1.0], [-0.04, 0.05, 1.0], [0.0, -0.05, 1.0], [0.03, 0.02, 1.0]], t)
    }
    /// Moved and turned as a whole the cell answers with nothing, and only so: six of the 24 ways to move it cost no work.
    #[test]
    fn six_ways_to_move_for_free() {
        for t in [1.0, 0.1, 0.032] { for x in [flat(t), round(t), bent(t)] {
            let mut k = vec![0.0; 576]; assert!(wall_k(&x, E, 0.3, &mut k) > 0.0);
            // by the size of the cell's sides, so that thick and thin ones are judged alike
            let (w, _) = jacobi(&mut k.clone(), 24, 1e-28, 60); let mut w = w; w.sort_by(|a, b| a.partial_cmp(b).unwrap());
            assert!(w[5].abs() < 1e-9 * w[23] && w[6] > 1e3 * w[5].abs() && w[6] > 1e-9 * w[23], "t {} {:?}", t, &w[4..8]);
            for m in 0..6 {
                let mut u = [0.0; 24];
                for i in 0..8 { let p = &x[3 * i..3 * i + 3]; match m { 0 | 1 | 2 => u[3 * i + m] = 1.0, 3 => { u[3 * i + 1] = -p[2]; u[3 * i + 2] = p[1]; } 4 => { u[3 * i] = p[2]; u[3 * i + 2] = -p[0]; } _ => { u[3 * i] = -p[1]; u[3 * i + 1] = p[0]; } } }
                let mut e = 0.0; for i in 0..24 { for j in 0..24 { e += u[i] * k[i * 24 + j] * u[j]; } } assert!(e.abs() < 1e-9 * w[23], "motion {} costs {:e}", m, e);
            }
        } }
    }
    /// The same strain everywhere gives the same stress everywhere, on a cell of any outline whose two faces are parallel. The forces at its corners
    /// are those of that stress when it has no shear across the wall (with one, the taken shear shares its force out in another way).
    #[test]
    fn an_even_strain_gives_an_even_stress() {
        let d = solid_d(E, 0.3);
        for t in [1.0, 0.032] { for (a, shear) in [([[1.0, 0.4, -0.3], [0.2, -0.7, 0.5], [0.6, 0.1, 0.9]], true), ([[1.0, 0.4, -0.3], [0.2, -0.7, 0.5], [0.3, -0.5, 0.9]], false)] {
            let x = flat(t); let mut u = [0.0; 24]; for i in 0..8 { for c in 0..3 { for h in 0..3 { u[3 * i + c] += a[c][h] * x[3 * i + h]; } } }
            let ev = [a[0][0], a[1][1], a[2][2], a[0][1] + a[1][0], a[1][2] + a[2][1], a[0][2] + a[2][0]]; let mut s = [0.0; 6]; for i in 0..6 { for j in 0..6 { s[i] += d[i * 6 + j] * ev[j]; } }
            for v in wall_stress(&x, &u, E, 0.3) { for i in 0..6 { assert!((v[i] - s[i]).abs() < 1e-9 * E, "{:?} {:?}", v, s); } }
            if shear { continue; }
            let mut k = vec![0.0; 576]; wall_k(&x, E, 0.3, &mut k); let gp = 1.0 / 3f64.sqrt(); let mut f = [0.0; 24];
            for g in &SG { let q = sh8([g[0] * gp, g[1] * gp, g[2] * gp], &x); for i in 0..8 { let (gx, gy, gz) = (q.g[0][i], q.g[1][i], q.g[2][i]); f[3 * i] += q.det * (gx * s[0] + gy * s[3] + gz * s[5]); f[3 * i + 1] += q.det * (gx * s[3] + gy * s[1] + gz * s[4]); f[3 * i + 2] += q.det * (gx * s[5] + gy * s[4] + gz * s[2]); } }
            let top = f.iter().fold(0f64, |m, v| m.max(v.abs()));
            for i in 0..24 { let mut r = 0.0; for j in 0..24 { r += k[i * 24 + j] * u[j]; } assert!((r - f[i]).abs() < 1e-8 * top, "{} {} {}", i, r, f[i]); }
        } }
    }
    /// A slab bent evenly both ways and twisted: the stress on its faces is that of a plate, E t / 2 (kx + nu ky) / (1 - nu^2), with none across it.
    #[test]
    fn an_even_bend_gives_a_plates_stress() {
        let (nu, t, kx, ky, kxy) = (0.3, 0.032, 1e-3, -4e-4, 3e-4); let x = [0.0, 0.0, 1.0, 0.0, 1.0, 0.8, 0.0, 0.8]; let mut p = Vec::new(); let mut u = Vec::new();
        for s in [-0.5, 0.5] { for a in 0..4 {
            let (a0, b0, z) = (x[2 * a], x[2 * a + 1], s * t); p.extend_from_slice(&[a0, b0, z]);
            u.extend_from_slice(&[-z * (kx * a0 + kxy * b0), -z * (ky * b0 + kxy * a0), 0.5 * (kx * a0 * a0 + ky * b0 * b0) + kxy * a0 * b0]);
        } }
        let v = wall_stress(&p, &u, E, nu); let c = E / (1.0 - nu * nu); let want = [-c * t / 2.0 * (kx + nu * ky), -c * t / 2.0 * (ky + nu * kx), 0.0, -E / (1.0 + nu) * t / 2.0 * kxy];
        for i in 0..4 { assert!((v[1][i] - want[i]).abs() < 1e-6 * want[0].abs() && (v[0][i] + want[i]).abs() < 1e-6 * want[0].abs() && v[2][i].abs() < 1e-6 * want[0].abs(), "{} {:?} {:?}", i, v, want); }
    }
    /// Three corners: the fourth node of each face repeats the third, as where a flat meets a round wall.
    #[test]
    fn three_corners_do() {
        let z = [0.0, 0.0, 1.0]; let x = cell([[0.0, 0.0, 0.0], [1.0, 0.0, 0.0], [0.3, 0.8, 0.0], [0.3, 0.8, 0.0]], [z; 4], 0.032); let mut k = vec![0.0; 576];
        assert!((wall_k(&x, E, 0.3, &mut k) - 0.4 * 0.032).abs() < 1e-12); assert!(k.iter().all(|v| v.is_finite()));
    }
    /// A laminate of one material answers as a plate of it: six free motions, the forces of an even pull and the moments of an even bend; shifted layers turn a pull into a bend.
    #[test]
    fn a_layered_wall_of_one_material_is_a_plate() {
        let (e, nu, t) = (70e9, 0.3, 0.05); let c = e / (1.0 - nu * nu); let f = |s: f64| [c * s, c * nu * s, c * s, 0.5 * (1.0 - nu) * c * s]; let g = e / 2.6 * t * 5.0 / 6.0;
        let l = Lam { a: f(t), b: [0.0; 4], d: f(t * t * t / 12.0), s: [g, g], mt: 0.0, mr: 0.0, dir: [0.8, 0.6, 0.0] };
        for x in [flat(t), round(t), bent(t)] { let mut k = vec![0.0; 576]; assert!(lam_wall(&x, &l, &mut k)); let (w, _) = jacobi(&mut k.clone(), 24, 1e-28, 60); let mut w = w; w.sort_by(|a, b| a.partial_cmp(b).unwrap()); assert!(w[5].abs() < 1e-9 * w[23] && w[6] > 1e3 * w[5].abs(), "{:?}", &w[4..8]);
            // beside the cell of one material: how much work it takes to bend and to stretch both alike
            let mut k3 = vec![0.0; 576]; wall_k(&x, e, nu, &mut k3); let tr = |k: &[f64]| (0..24).map(|i| k[i * 25]).sum::<f64>(); assert!((tr(&k) / tr(&k3)) > 0.3 && (tr(&k) / tr(&k3)) < 1.5); }
        let x = [0.0, 0.0, 1.0, 0.0, 1.0, 0.8, 0.0, 0.8]; let (kx, ky) = (1e-3, -4e-4); let mut p = Vec::new(); let mut u = Vec::new(); let l = Lam { dir: [1.0, 0.0, 0.0], ..l };
        for s in [-0.5, 0.5] { for a in 0..4 { let (a0, b0, z) = (x[2 * a], x[2 * a + 1], s * t); p.extend_from_slice(&[a0, b0, z]); u.extend_from_slice(&[2e-5 * a0 - z * kx * a0, -z * ky * b0, 0.5 * (kx * a0 * a0 + ky * b0 * b0)]); } }
        let v = lam_forces(&p, &u, &l); let d = c * t * t * t / 12.0; for (a, b) in v.iter().zip([c * t * 2e-5, c * nu * t * 2e-5, 0.0, -d * (kx + nu * ky), -d * (ky + nu * kx), 0.0]) { assert!((a - b).abs() < 1e-6 * c * t * 2e-5, "{:?} {}", v, b); }
        let mut b = l.clone(); for i in 0..4 { b.b[i] = 0.01 * l.a[i]; } let v = lam_forces(&p, &p.iter().enumerate().map(|(i, x)| if i % 3 == 0 { 1e-5 * x } else { 0.0 }).collect::<Vec<_>>(), &b); assert!((v[3] - 0.01 * c * t * 1e-5).abs() < 1e-3 * v[3]);
    }
}
