//! Solid cells of six faces and fewer in one row of eight corners. A brick has eight corners of its own; a wedge, a pyramid and a
//! tetrahedron are bricks some of whose corners fall together, and their rows say so by naming a node more than once:
//!     brick  a b c d e f g h      wedge  a b c c d e f f      pyramid  a b c d p p p p      tetrahedron  a b c c p p p p
//! With corners together, the eight shape functions of the brick add up to those of the smaller cell: straight lines over a face of three
//! corners, the brick's own over a face of four. So two cells that share a face move it alike, whatever they are, and no gap opens.
use crate::geom::*;

pub const HEX: usize = 8; pub const WEDGE: usize = 6; pub const PYRAMID: usize = 5; pub const TET: usize = 4;
/// What a row of eight nodes is.
#[inline] pub fn kind(r: &[u32]) -> usize { if r[4] == r[7] { if r[2] == r[3] { TET } else { PYRAMID } } else if r[2] == r[3] { WEDGE } else { HEX } }
/// Where the corners of each kind sit in its row.
pub fn seats(k: usize) -> &'static [usize] { match k { HEX => &[0, 1, 2, 3, 4, 5, 6, 7], WEDGE => &[0, 1, 2, 4, 5, 6], PYRAMID => &[0, 1, 2, 3, 4], _ => &[0, 1, 2, 4] } }
/// The faces by their seats in the row, turned so that their normal looks out; a face of three corners names the last twice.
pub fn faces(k: usize) -> &'static [[usize; 4]] {
    match k {
        HEX => &[[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]],
        WEDGE => &[[0, 2, 1, 1], [4, 5, 6, 6], [0, 1, 5, 4], [1, 2, 6, 5], [2, 0, 4, 6]],
        PYRAMID => &[[0, 3, 2, 1], [0, 1, 4, 4], [1, 2, 4, 4], [2, 3, 4, 4], [3, 0, 4, 4]],
        _ => &[[0, 2, 1, 1], [0, 1, 4, 4], [1, 2, 4, 4], [2, 0, 4, 4]],
    }
}
/// The sides by their seats.
pub fn sides(k: usize) -> &'static [[usize; 2]] {
    match k {
        HEX => &[[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]],
        WEDGE => &[[0, 1], [1, 2], [2, 0], [4, 5], [5, 6], [6, 4], [0, 4], [1, 5], [2, 6]],
        PYRAMID => &[[0, 1], [1, 2], [2, 3], [3, 0], [0, 4], [1, 4], [2, 4], [3, 4]],
        _ => &[[0, 1], [1, 2], [2, 0], [0, 4], [1, 4], [2, 4]],
    }
}
/// The three neighbours of every corner, by seats, so that a well shaped cell gives a volume above zero; the corner of a pyramid's top has four and is looked at twice.
fn corners(k: usize) -> &'static [[usize; 4]] {
    match k {
        HEX => &[[0, 1, 3, 4], [1, 2, 0, 5], [2, 3, 1, 6], [3, 0, 2, 7], [4, 7, 5, 0], [5, 4, 6, 1], [6, 5, 7, 2], [7, 6, 4, 3]],
        WEDGE => &[[0, 1, 2, 4], [1, 2, 0, 5], [2, 0, 1, 6], [4, 6, 5, 0], [5, 4, 6, 1], [6, 5, 4, 2]],
        PYRAMID => &[[0, 1, 3, 4], [1, 2, 0, 4], [2, 3, 1, 4], [3, 0, 2, 4]],
        _ => &[[0, 1, 2, 4], [1, 2, 0, 4], [2, 0, 1, 4], [4, 2, 1, 0]],
    }
}
/// How well a cell is shaped: at each corner the volume its three sides span over the product of their lengths, set to 1 for the cell's best
/// shape (a box, a wedge with even triangles, a pyramid or tetrahedron with even sides); the least of them. Zero or less: folded.
pub fn shape(p: &[V3; 8], k: usize) -> f64 {
    let full = match k { HEX => 1.0, WEDGE => 0.75f64.sqrt(), _ => 0.5f64.sqrt() }; let mut least = f64::INFINITY;
    for c in corners(k) {
        let (a, b, d) = (sub(p[c[1]], p[c[0]]), sub(p[c[2]], p[c[0]]), sub(p[c[3]], p[c[0]])); let l = len(a) * len(b) * len(d);
        let v = if l > 0.0 { dot(cross(a, b), d) / l } else { -1.0 }; if v < least { least = v; }
    }
    (least / full).min(1.0)
}
/// False for a cell that is folded somewhere inside though its corners look right: such a cell cannot be summed over.
pub fn sound(p: &[V3; 8], k: usize) -> bool { let g = [-0.7745966692414834, 0.0, 0.7745966692414834]; g.iter().all(|&x| g.iter().all(|&y| g.iter().all(|&z| at(p, k, [x, y, z], 0).det > 0.0))) }
#[inline] pub fn place(x: &[V3], r: &[u32]) -> [V3; 8] { let mut p = [[0.0; 3]; 8]; for i in 0..8 { p[i] = x[r[i] as usize]; } p }
/// The volume, from the cell's faces (a face of four corners as the mean of its two ways to be cut in two).
pub fn volume(p: &[V3; 8], k: usize) -> f64 {
    let o = p[0]; let mut v = 0.0;
    for f in faces(k) { let q = [p[f[0]], p[f[1]], p[f[2]], p[f[3]]]; if f[2] == f[3] { v += six(o, q[0], q[1], q[2]) * 2.0; } else { v += six(o, q[0], q[1], q[2]) + six(o, q[0], q[2], q[3]) + six(o, q[0], q[1], q[3]) + six(o, q[1], q[2], q[3]); } }
    v / 12.0
}
/* ---------- stiffness ---------- */
use crate::dense::chol;
const SG: [[f64; 3]; 8] = [[-1., -1., -1.], [1., -1., -1.], [1., 1., -1.], [-1., 1., -1.], [-1., -1., 1.], [1., -1., 1.], [1., 1., 1.], [-1., 1., 1.]];
/// At a place of the cell: the shape functions of its corners (in the order of `seats`) and of the middles of its curved sides, their slopes, and the volume that a unit of the brick's own space takes there.
pub struct At { pub n: [f64; 20], pub g: [V3; 20], pub det: f64, pub inv: [V3; 3] }
/// The function of a side's middle: 4 Ni Nj S / T, where S and T are sums of corner functions. On a face it meets it is the curve
/// 1 - x^2 along the side that dies away in a straight line to the other sides, the same from every cell round the side; on the others it is nothing.
fn ratio(k: usize, side: [usize; 2]) -> (&'static [usize], &'static [usize]) {
    const HI: [[usize; 2]; 0] = []; let _ = HI;
    match k { TET => (&[], &[]), WEDGE => { let (a, b) = (side[0], side[1]); if b == a + 4 { (&[], &[0, 1]) } else if a < 3 { (&[], &[0, 1, 2]) } else { (&[], &[4, 5, 6]) } } PYRAMID => { if side[1] == 4 { (&[], &[]) } else { (&[0, 1, 2, 3], &[0, 1]) } } _ => (&[], &[0, 1]) }
}
pub fn at(p: &[V3; 8], k: usize, w: V3, curved: u16) -> At {
    let mut n8 = [0.0; 8]; let mut d8 = [[0.0; 3]; 8];
    for i in 0..8 { let (a, b, c) = (1.0 + SG[i][0] * w[0], 1.0 + SG[i][1] * w[1], 1.0 + SG[i][2] * w[2]); n8[i] = 0.125 * a * b * c; d8[i] = [0.125 * SG[i][0] * b * c, 0.125 * SG[i][1] * a * c, 0.125 * SG[i][2] * a * b]; }
    // corners that fall together act as one
    let join: &[(usize, usize)] = match k { WEDGE => &[(3, 2), (7, 6)], PYRAMID => &[(5, 4), (6, 4), (7, 4)], TET => &[(3, 2), (5, 4), (6, 4), (7, 4)], _ => &[] };
    for &(a, b) in join { n8[b] += n8[a]; d8[b] = add(d8[b], d8[a]); }
    let l = seats(k); let mut j = [[0.0; 3]; 3]; for &s in l { for a in 0..3 { for c in 0..3 { j[a][c] += d8[s][a] * p[s][c]; } } }
    let u = [cross(j[1], j[2]), cross(j[2], j[0]), cross(j[0], j[1])]; let det = dot(j[0], u[0]); let inv = [mul(u[0], 1.0 / det), mul(u[1], 1.0 / det), mul(u[2], 1.0 / det)];
    let real = |d: V3| [inv[0][0] * d[0] + inv[1][0] * d[1] + inv[2][0] * d[2], inv[0][1] * d[0] + inv[1][1] * d[1] + inv[2][1] * d[2], inv[0][2] * d[0] + inv[1][2] * d[1] + inv[2][2] * d[2]];
    let mut o = At { n: [0.0; 20], g: [[0.0; 3]; 20], det, inv }; for (i, &s) in l.iter().enumerate() { o.n[i] = n8[s]; o.g[i] = real(d8[s]); }
    let mut m = l.len();
    for (i, q) in sides(k).iter().enumerate() {
        if curved >> i & 1 == 0 { continue; } let (a, b) = (q[0], q[1]); let (up, un) = ratio(k, *q); let sum = |l: &[usize]| if l.is_empty() { (1.0, [0.0; 3]) } else { l.iter().fold((0.0, [0.0; 3]), |t, &s| (t.0 + n8[s], add(t.1, d8[s]))) };
        let (sv, sd) = sum(up); let (tv, td) = if un == [0, 1] { (n8[a] + n8[b], add(d8[a], d8[b])) } else { sum(un) };
        let f = 4.0 * n8[a] * n8[b] * sv / tv; let mut d = [0.0; 3]; for c in 0..3 { d[c] = 4.0 * ((d8[a][c] * n8[b] + n8[a] * d8[b][c]) * sv + n8[a] * n8[b] * sd[c]) / tv - f * td[c] / tv; }
        // the middle's value is the movement there: half of its function comes off each of the side's two corners
        let g = real(d); o.n[m] = f; o.g[m] = g; m += 1; for s in [a, b] { let i = l.iter().position(|&q| q == s).unwrap(); o.n[i] -= 0.5 * f; o.g[i] = along(o.g[i], g, -0.5); }
    }
    o
}
const G2: [(f64, f64); 2] = [(-0.5773502691896257, 1.0), (0.5773502691896257, 1.0)];
const G3: [(f64, f64); 3] = [(-0.7745966692414834, 5.0 / 9.0), (0.0, 8.0 / 9.0), (0.7745966692414834, 5.0 / 9.0)];
/// The stiffness over the cell's corners and the middles of its curved sides, three movements each, row by row; `extra`: which of the brick's
/// own bending shapes 1 - x^2, 1 - y^2, 1 - z^2 it gets (bits 0 to 2). Returns how many nodes, or 0 for a cell too badly shaped to use.
pub fn stiff(p: &[V3; 8], k: usize, e: f64, nu: f64, curved: u16, extra: u8, out: &mut Vec<f64>) -> usize {
    let nc = seats(k).len() + curved.count_ones() as usize; let own: Vec<usize> = (0..3).filter(|&i| extra >> i & 1 == 1).collect(); let nt = nc + own.len(); let w = 3 * nt; let mut f = vec![0.0; w * w];
    let (l, mu) = (e * nu / ((1.0 + nu) * (1.0 - 2.0 * nu)), e / (2.0 * (1.0 + nu))); let gp: &[(f64, f64)] = if curved == 0 { &G2 } else { &G3 }; let mid = at(p, k, [0.0; 3], 0);
    for x in gp { for y in gp { for z in gp {
        let q = [x.0, y.0, z.0]; let a = at(p, k, q, curved); if !(a.det > 0.0) { return 0; } let v = x.1 * y.1 * z.1 * a.det; let mut g = [[0.0; 3]; 23]; g[..nc].copy_from_slice(&a.g[..nc]);
        for (i, &c) in own.iter().enumerate() { g[nc + i] = mul(mid.inv[c], -2.0 * q[c] * mid.det / a.det); }
        for a in 0..nt { for b in a..nt { let d = dot(g[a], g[b]); for i in 0..3 { for j in 0..3 { f[(3 * a + i) * w + 3 * b + j] += v * (l * g[a][i] * g[b][j] + mu * g[a][j] * g[b][i] + if i == j { mu * d } else { 0.0 }); } } } }
    } } }
    for a in 0..w { for b in 0..a { f[a * w + b] = f[b * w + a]; } }
    let n = 3 * nc; let m = 3 * own.len(); out.clear(); out.resize(n * n, 0.0);
    if m > 0 {
        let mut kaa = vec![0.0; m * m]; for i in 0..m { for j in 0..m { kaa[i * m + j] = f[(n + i) * w + n + j]; } } if !chol(&mut kaa, m) { return 0; }
        let mut y = vec![0.0; n * m]; for i in 0..n { for h in 0..m { let mut v = f[i * w + n + h]; for q in 0..h { v -= kaa[h * m + q] * y[i * m + q]; } y[i * m + h] = v / kaa[h * m + h]; } }
        for i in 0..n { for j in 0..n { let mut v = f[i * w + j]; for h in 0..m { v -= y[i * m + h] * y[j * m + h]; } out[i * n + j] = v; } }
    } else { for i in 0..n { out[i * n..i * n + n].copy_from_slice(&f[i * w..i * w + n]); } }
    nc
}
/// The integrals of the shape functions: what each node carries of an even load over the volume.
pub fn shares(p: &[V3; 8], k: usize, curved: u16) -> [f64; 20] { let mut o = [0.0; 20]; for x in G3 { for y in G3 { for z in G3 { let a = at(p, k, [x.0, y.0, z.0], curved); let v = x.1 * y.1 * z.1 * a.det; for i in 0..20 { o[i] += v * a.n[i]; } } } } o }

/* ---------- rows of a mixed model: eight corners, then the middles of the sides ---------- */
/// The nodes of a cell, each once: its corners in the order of `seats`, then the middles of its curved sides. Gives how many, and which sides are curved.
pub fn nodes(r: &[u32], out: &mut [u32; 20]) -> (usize, u16) {
    let k = kind(r); let mut n = 0; for &s in seats(k) { out[n] = r[s]; n += 1; } let mut c = 0; for i in 0..sides(k).len() { if r[8 + i] != r[0] { out[n] = r[8 + i]; n += 1; c |= 1 << i; } } (n, c)
}
pub fn curved(r: &[u32]) -> u16 { let mut c = 0; for i in 0..sides(kind(r)).len() { if r[8 + i] != r[0] { c |= 1 << i; } } c }
/// The bending shapes of its own that a cell gets: a brick all three, except along a direction whose four sides are curved already; a wedge none.
pub fn own(k: usize, c: u16) -> u8 { if k != HEX { return 0; } let mut o = 7; for (i, m) in [0b0000_0101_0101u16, 0b0000_1010_1010, 0b1111_0000_0000].iter().enumerate() { if c & m == *m { o &= !(1 << i); } } o }
/// Over one of the six faces of the brick that a cell's row makes (z = -1, z = 1, y = -1, y = 1, x = -1, x = 1 of its own space), at nine points: the shape
/// functions there and the face's outward normal, as long as the area the point stands for. A face that has shrunk to a side or a corner gives nothing.
pub fn on_face(p: &[V3; 8], k: usize, c: u16, f: usize, each: &mut dyn FnMut(&[f64; 20], V3)) {
    let (a, s) = (2 - f / 2, if f & 1 == 0 { -1.0 } else { 1.0 }); let mut flat = 0.0;
    for turn in 0..2 { for x in G3 { for y in G3 { let mut w = [0.0; 3]; w[a] = s; w[(a + 1) % 3] = x.0; w[(a + 2) % 3] = y.0;
        let h = 1e-4; let mut t = [[0.0; 3]; 2]; for d in 0..2 { let pl = |z: f64| { let mut w = w; w[(a + 1 + d) % 3] += z; corner_place(p, k, w) }; t[d] = mul(sub(pl(h), pl(-h)), 0.5 / h); } let n = mul(cross(t[0], t[1]), s * x.1 * y.1);
        if turn == 0 { flat += len(n); } else { let mut q = w; q[a] *= 1.0 - 1e-9; each(&at(p, k, q, c).n, n); } } }
        if !(flat > 1e-9 * dist2(p[0], p[6]).max(dist2(p[1], p[4]))) { return; } }
}
/// The place of a point of the brick's own space.
fn corner_place(p: &[V3; 8], k: usize, w: V3) -> V3 { let mut o = [0.0; 3]; let to: [usize; 8] = match k { HEX => [0, 1, 2, 3, 4, 5, 6, 7], WEDGE => [0, 1, 2, 2, 4, 5, 6, 6], PYRAMID => [0, 1, 2, 3, 4, 4, 4, 4], _ => [0, 1, 2, 2, 4, 4, 4, 4] }; for i in 0..8 { o = along(o, p[to[i]], 0.125 * (1.0 + SG[i][0] * w[0]) * (1.0 + SG[i][1] * w[1]) * (1.0 + SG[i][2] * w[2])); } o }
/// Eight corners' table to the six of a wedge: rows and columns of the corners that fall together are added up.
pub fn fold(k: &mut [f64]) {
    let to = [0usize, 1, 2, 2, 3, 4, 5, 5]; let mut o = [0.0; 324];
    for a in 0..8 { for b in 0..8 { for i in 0..3 { for j in 0..3 { o[(3 * to[a] + i) * 18 + 3 * to[b] + j] += k[(3 * a + i) * 24 + 3 * b + j]; } } } } k[..324].copy_from_slice(&o);
}
/// The integrals of Ni Nj.
pub fn masses(p: &[V3; 8], k: usize, c: u16, out: &mut Vec<f64>) {
    let n = seats(k).len() + c.count_ones() as usize; out.clear(); out.resize(n * n, 0.0);
    for x in G3 { for y in G3 { for z in G3 { let a = at(p, k, [x.0, y.0, z.0], c); let v = x.1 * y.1 * z.1 * a.det; for i in 0..n { for j in 0..n { out[i * n + j] += v * a.n[i] * a.n[j]; } } } } }
}
/// The stresses (xx yy zz xy yz zx) at the eight seats of the row: taken at the eight points where the cell is summed, with its own bending shapes in, and
/// carried out to the corners by the straight-line field that fits them best.
pub fn stresses(p: &[V3; 8], k: usize, e: f64, nu: f64, c: u16, extra: u8, u: &[V3; 20]) -> [[f64; 6]; 8] {
    let n = seats(k).len() + c.count_ones() as usize; let (l, mu) = (e * nu / ((1.0 + nu) * (1.0 - 2.0 * nu)), e / (2.0 * (1.0 + nu))); let mid = at(p, k, [0.0; 3], 0);
    let own: Vec<usize> = (0..3).filter(|&i| extra >> i & 1 == 1).collect(); let m = own.len(); let mut a = [[0.0; 3]; 3];
    let gp: &[(f64, f64)] = if c == 0 { &G2 } else { &G3 }; let grad = |q: V3, det: f64, i: usize| mul(mid.inv[own[i]], -2.0 * q[own[i]] * mid.det / det);
    let sig = |g: [V3; 3]| -> [f64; 6] { let tr = l * (g[0][0] + g[1][1] + g[2][2]); [tr + 2.0 * mu * g[0][0], tr + 2.0 * mu * g[1][1], tr + 2.0 * mu * g[2][2], mu * (g[0][1] + g[1][0]), mu * (g[1][2] + g[2][1]), mu * (g[2][0] + g[0][2])] };   // g[i][j]: movement i along j
    let field = |s: &At| { let mut g = [[0.0; 3]; 3]; for i in 0..n { for h in 0..3 { for j in 0..3 { g[h][j] += u[i][h] * s.g[i][j]; } } } g };
    if m > 0 {   // the sizes of the own shapes that leave them without a force
        let w = 3 * m; let mut kaa = vec![0.0; w * w]; let mut f = vec![0.0; w];
        for x in gp { for y in gp { for z in gp { let q = [x.0, y.0, z.0]; let s = at(p, k, q, c); let v = x.1 * y.1 * z.1 * s.det; let t = sig(field(&s)); let tt = [[t[0], t[3], t[5]], [t[3], t[1], t[4]], [t[5], t[4], t[2]]];
            for i in 0..m { let gi = grad(q, s.det, i); for h in 0..3 { f[3 * i + h] -= v * dot(tt[h], gi); } for j in 0..m { let gj = grad(q, s.det, j); let d = dot(gi, gj); for h in 0..3 { for o in 0..3 { kaa[(3 * i + h) * w + 3 * j + o] += v * (l * gi[h] * gj[o] + mu * gi[o] * gj[h] + if h == o { mu * d } else { 0.0 }); } } } }
        } } }
        if chol(&mut kaa, w) { crate::dense::chol_solve(&kaa, w, &mut f, 0, 1); for i in 0..m { for h in 0..3 { a[i][h] = f[3 * i + h]; } } }
    }
    // the values at the points, and the best straight-line field through them: s = s0 + b . (x - xm)
    let mut pts = [([0.0; 3], [0.0; 6]); 8]; let mut i = 0;
    for x in &G2 { for y in &G2 { for z in &G2 { let q = [x.0, y.0, z.0]; let s = at(p, k, q, c); let mut g = field(&s); for o in 0..m { let d = grad(q, s.det, o); for h in 0..3 { for j in 0..3 { g[h][j] += a[o][h] * d[j]; } } } let line = at(p, k, q, 0); let r = seats(k).iter().enumerate().fold([0.0; 3], |t, (b, &se)| along(t, p[se], line.n[b])); pts[i] = (r, sig(g)); i += 1; } } }
    let xm = mul(pts.iter().fold([0.0; 3], |t, q| add(t, q.0)), 0.125); let mut sm = [0.0; 6]; for q in &pts { for j in 0..6 { sm[j] += q.1[j] / 8.0; } }
    let mut mm = [0.0; 9]; let mut rh = [[0.0; 3]; 6]; for q in &pts { let d = sub(q.0, xm); for i in 0..3 { for j in 0..3 { mm[3 * i + j] += d[i] * d[j]; } } for j in 0..6 { rh[j] = along(rh[j], d, q.1[j] - sm[j]); } }
    let tr = mm[0] + mm[4] + mm[8]; for i in 0..3 { mm[4 * i] += 1e-7 * tr; } let ok = chol(&mut mm, 3); if ok { for r in rh.iter_mut() { crate::dense::chol_solve(&mm, 3, r, 0, 1); } }
    let mut out = [[0.0; 6]; 8]; for s in 0..8 { let d = sub(p[s], xm); for j in 0..6 { out[s][j] = sm[j] + if ok { dot(rh[j], d) } else { 0.0 }; } } out
}

#[cfg(test)]
mod tests {
    use super::*;
    pub fn unit_cell(k: usize) -> ([u32; 8], Vec<V3>) {
        let h = 0.75f64.sqrt(); let s = 0.5f64.sqrt();
        match k {
            HEX => ([0, 1, 2, 3, 4, 5, 6, 7], vec![[0., 0., 0.], [1., 0., 0.], [1., 1., 0.], [0., 1., 0.], [0., 0., 1.], [1., 0., 1.], [1., 1., 1.], [0., 1., 1.]]),
            WEDGE => ([0, 1, 2, 2, 3, 4, 5, 5], vec![[0., 0., 0.], [1., 0., 0.], [0.5, h, 0.], [0., 0., 1.], [1., 0., 1.], [0.5, h, 1.]]),
            PYRAMID => ([0, 1, 2, 3, 4, 4, 4, 4], vec![[0., 0., 0.], [1., 0., 0.], [1., 1., 0.], [0., 1., 0.], [0.5, 0.5, s]]),
            _ => ([0, 1, 2, 2, 3, 3, 3, 3], vec![[0., 0., 0.], [1., 0., 0.], [0.5, h, 0.], [0.5, h / 3.0, (2.0f64 / 3.0).sqrt()]]),
        }
    }
    #[test]
    fn each_kind_knows_itself() {
        for (k, v) in [(HEX, 1.0), (WEDGE, 0.75f64.sqrt() / 2.0), (PYRAMID, 0.5f64.sqrt() / 3.0), (TET, 1.0 / 72f64.sqrt())] {
            let (r, x) = unit_cell(k); assert_eq!(kind(&r), k); let p = place(&x, &r);
            assert!((shape(&p, k) - 1.0).abs() < 1e-12, "{} {}", k, shape(&p, k)); assert!((volume(&p, k) - v).abs() < 1e-12, "{} {}", k, volume(&p, k));
            let mut s: Vec<usize> = sides(k).iter().flatten().copied().collect(); s.sort_unstable(); s.dedup(); assert_eq!(s, seats(k));
            assert_eq!(seats(k).len() + faces(k).len(), sides(k).len() + 2);   // corners and faces are two more than sides
        }
    }
    fn bumpy(k: usize) -> ([u32; 8], Vec<V3>) { let (r, mut x) = unit_cell(k); for (i, p) in x.iter_mut().enumerate() { for c in 0..3 { p[c] += 0.13 * (((i * 7 + c * 5) % 11) as f64 / 5.0 - 1.0); } } (r, x) }
    /// Every kind, straight, with some and with all sides curved: the functions add up to one and give back a straight field; six ways to move cost nothing and no more; the forces of an even
    /// stress are those of that stress on the cell's faces, so cells of all kinds side by side pass an even stress on exactly.
    #[test]
    fn stiffness_of_every_kind() {
        use crate::dense::jacobi;
        for k in [HEX, WEDGE, PYRAMID, TET] { for curved in [0u16, 0b101, (1 << sides(k).len()) - 1] { for own in [0u8, 7] {
            if own > 0 && (k != HEX || curved > 5) { continue; } let (r, x) = bumpy(k); let p = place(&x, &r); let mut m = Vec::new(); let nc = stiff(&p, k, 1.0, 0.3, curved, own, &mut m); assert!(nc > 0); let n = 3 * nc;
            let q = at(&p, k, [0.2, -0.3, 0.1], curved); let s: f64 = q.n[..nc].iter().sum(); assert!((s - 1.0).abs() < 1e-12);
            let (w, _) = jacobi(&mut m.clone(), n, 1e-28, 60); let mut w = w; w.sort_by(|a, b| a.partial_cmp(b).unwrap()); assert!(w[5].abs() < 1e-10 * w[n - 1] && w[6] > 1e-5 * w[n - 1], "kind {} curved {:b} {:?}", k, curved, &w[..8]);
            // an even strain: corners and middles move with it
            let a = [[1.0, 0.4, -0.3], [0.2, -0.7, 0.5], [0.6, 0.1, 0.9]]; let mut u = vec![0.0; n]; let mut pl: Vec<V3> = seats(k).iter().map(|&s| p[s]).collect(); for (i, q) in sides(k).iter().enumerate() { if curved >> i & 1 == 1 { pl.push(mul(add(p[q[0]], p[q[1]]), 0.5)); } } for (i, q) in pl.iter().enumerate() { for c in 0..3 { for h in 0..3 { u[3 * i + c] += a[c][h] * q[h]; } } }
            let (l, mu) = (0.3 / (1.3 * 0.4), 1.0 / 2.6); let tr = a[0][0] + a[1][1] + a[2][2]; let sg = |i: usize, j: usize| mu * (a[i][j] + a[j][i]) + if i == j { l * tr } else { 0.0 };
            // the same forces from the faces: the stress times the integral of N n over each (fine sums over the face of the brick's own space)
            let mut f = vec![0.0; n]; let m2 = 24;
            for c in 0..3 { for s in [-1.0, 1.0] { for i in 0..m2 { for j in 0..m2 { let t = |i: usize| -1.0 + (2 * i + 1) as f64 / m2 as f64; let mut w = [0.0; 3]; w[c] = s * (1.0 - 1e-9); w[(c + 1) % 3] = t(i); w[(c + 2) % 3] = t(j); let q = at(&p, k, w, curved); let nr = mul(q.inv[c], s * q.det * 4.0 / (m2 * m2) as f64); for b in 0..nc { for h in 0..3 { for g in 0..3 { f[3 * b + h] += q.n[b] * sg(h, g) * nr[g]; } } } } } } }
            for i in 0..n { let mut v = 0.0; for j in 0..n { v += m[i * n + j] * u[j]; } assert!((v - f[i]).abs() < 3e-3, "kind {} curved {:b} own {} row {}: {} {}", k, curved, own, i, v, f[i]); }
        } } }
    }
    /// Rows of twenty: each node once, sides told from the corner that stands for none, and the masses add up to the volume. A bent bar of one brick gives the stress of a beam at its corners.
    #[test]
    fn rows_masses_and_stresses() {
        for k in [HEX, WEDGE, PYRAMID, TET] { let (r, x) = bumpy(k); let mut row = [r[0]; 20]; row[..8].copy_from_slice(&r); row[8] = 90; row[10] = 91; let mut o = [0; 20]; let (n, c) = nodes(&row, &mut o); assert_eq!((n, c), (seats(k).len() + 2, 5)); let p = place(&x, &r); let mut m = Vec::new(); masses(&p, k, c, &mut m); let t: f64 = m.iter().sum(); assert!((t - volume(&p, k)).abs() < 1e-3 * t, "{} {} {}", k, t, volume(&p, k)); }
        let (r, x) = unit_cell(HEX); let p = place(&x, &r); let mut u = [[0.0; 3]; 20]; for i in 0..8 { let (a, z) = (x[i][0] - 0.5, x[i][2] - 0.5); u[i] = [a * z, 0.0, -a * a / 2.0]; } let s = stresses(&p, HEX, 1000.0, 0.0, 0, 7, &u); for i in 0..8 { assert!((s[i][0] - 1000.0 * (x[i][2] - 0.5)).abs() < 1e-2 && s[i][5].abs() < 1e-9, "{:?}", s[i]); }
        // which sides of a brick run along x, y and z
        let (_, x) = unit_cell(HEX); for (i, q) in sides(HEX).iter().enumerate() { let d = (0..3).find(|&c| x[q[0]][c] != x[q[1]][c]).unwrap(); assert_eq!(own(HEX, !(1 << i) & 0xfff), 1 << d); }
    }
    /// The faces close the cell: their normals add up to nothing and give its volume, and an even pressure on a face is shared out whole.
    #[test]
    fn faces_close_a_cell() {
        for k in [HEX, WEDGE, PYRAMID, TET] { for c in [0u16, 0b1011] { let (r, x) = bumpy(k); let p = place(&x, &r); let (mut t, mut v, mut nf) = ([0.0; 3], 0.0, 0);
            for f in 0..6 { let mut n = 0; on_face(&p, k, c, f, &mut |s, nr| { n += 1; assert!((s.iter().sum::<f64>() - 1.0).abs() < 1e-9); t = add(t, nr); let mut pl = [0.0; 3]; for (i, &q) in seats(k).iter().enumerate() { pl = along(pl, p[q], s[i]); } let mut m = seats(k).len(); for (i, q) in sides(k).iter().enumerate() { if c >> i & 1 == 1 { pl = along(pl, add(p[q[0]], p[q[1]]), 0.5 * s[m]); m += 1; } } v += dot(pl, nr) / 3.0; }); nf += (n > 0) as usize; assert!(n == 0 || n == 9); }
            assert_eq!(nf, faces(k).len());
            assert!(len(t) < 1e-9 && (v - volume(&p, k)).abs() < 1e-7, "{} {:?} {} {}", k, t, v, volume(&p, k)); } }
    }
}
