//! The flat four-node shell (MITC4 bending and shear, membrane with incompatible modes, drilling stiffness)
//! and the eight-node brick with nine incompatible modes.
use crate::dense::{chol, chol_solve};

fn gp() -> f64 { 1.0 / 3f64.sqrt() }

#[inline] fn cross(a: [f64; 3], b: [f64; 3]) -> [f64; 3] { [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]] }
#[inline] fn dot(a: [f64; 3], b: [f64; 3]) -> f64 { a[0] * b[0] + a[1] * b[1] + a[2] * b[2] }
#[inline] fn unit(a: [f64; 3]) -> [f64; 3] { let n = dot(a, a).sqrt(); [a[0] / n, a[1] / n, a[2] / n] }

/// C (n x m) += w * B' D A, B is r rows of length n, A is r rows of length m, D is r x r. T is scratch of r*m.
pub fn btda(c: &mut [f64], n: usize, m: usize, b: &[f64], a: &[f64], r: usize, d: &[f64], w: f64, t: &mut [f64]) {
    for k in 0..r { for j in 0..m { let mut s = 0.0; for i in 0..r { s += d[k * r + i] * a[i * m + j]; } t[k * m + j] = s * w; } }
    for k in 0..r { for i in 0..n {
        let bv = b[k * n + i]; if bv == 0.0 { continue; }
        let (o, p) = (i * m, k * m);
        for j in 0..m { c[o + j] += bv * t[p + j]; }
    } }
}
/// K (n x n) -= Kua inv(Kaa) Kua'. Returns false if Kaa is not positive definite.
pub fn condense(k: &mut [f64], n: usize, kua: &[f64], kaa: &mut [f64], m: usize) -> bool {
    let mut s = vec![0.0; m * n];
    if !chol(kaa, m) { return false; }
    for j in 0..n { for i in 0..m { s[i * n + j] = kua[j * m + i]; } chol_solve(kaa, m, &mut s, j, n); }
    for i in 0..n { for kk in 0..m {
        let a = kua[i * m + kk]; if a == 0.0 { continue; }
        for j in 0..n { k[i * n + j] -= a * s[kk * n + j]; }
    } }
    true
}
/// Local to global axes: R holds the local axes in its rows.
pub fn rotate(k: &mut [f64], n: usize, r: &[f64; 9]) {
    let nb = n / 3; let mut t = [0.0; 9];
    for a in 0..nb { for b in 0..nb {
        for i in 0..3 { for j in 0..3 { let mut s = 0.0; for q in 0..3 { s += k[(3 * a + i) * n + 3 * b + q] * r[q * 3 + j]; } t[i * 3 + j] = s; } }
        for i in 0..3 { for j in 0..3 { let mut s2 = 0.0; for q in 0..3 { s2 += r[q * 3 + i] * t[q * 3 + j]; } k[(3 * a + i) * n + 3 * b + j] = s2; } }
    } }
}

/* ---------- shell ---------- */
const XI: [f64; 4] = [-1.0, 1.0, 1.0, -1.0];
const ET: [f64; 4] = [-1.0, -1.0, 1.0, 1.0];
/// The flat frame of a four-node shell: its axes, the corners in its plane, the centre, and how far the corners stand off the
/// plane (z, the largest of them in warp). `flat` is true when they do not, to rounding.
pub struct Frame4 { pub r: [f64; 9], pub x: [f64; 4], pub y: [f64; 4], pub c: [f64; 3], pub warp: f64, pub z: [f64; 4], pub flat: bool }
/// A warped element is worked out flat, on the corners dropped onto its plane. Each real corner carries its dropped one on a
/// rigid arm of length z along the normal: u_x of the dropped corner is u_x - z turn_y, u_y is u_y + z turn_x. Without the arms a
/// warped element resists being turned as a whole, as if it were tied to the ground. This is K <- W' K W for that rule.
pub fn arms_k(k: &mut [f64], z: &[f64; 4]) {
    for i in 0..4 { let (h, o) = (z[i], 6 * i); for r in 0..24 { k[r * 24 + o + 4] -= h * k[r * 24 + o]; k[r * 24 + o + 3] += h * k[r * 24 + o + 1]; } }
    for i in 0..4 { let (h, o) = (z[i], 6 * i); for c in 0..24 { k[(o + 4) * 24 + c] -= h * k[o * 24 + c]; k[(o + 3) * 24 + c] += h * k[(o + 1) * 24 + c]; } }
}
/// The same rule for nodal values in the element's axes: the real corners' values become the dropped corners'.
pub fn arms_u(ul: &mut [f64; 24], z: &[f64; 4]) { for i in 0..4 { let (h, o) = (z[i], 6 * i); ul[o] -= h * ul[o + 4]; ul[o + 1] += h * ul[o + 3]; } }
pub fn frame4(x: &[f64]) -> Frame4 {
    let n = unit(cross([x[6] - x[0], x[7] - x[1], x[8] - x[2]], [x[9] - x[3], x[10] - x[4], x[11] - x[5]]));
    let mut e1 = [x[3] + x[6] - x[0] - x[9], x[4] + x[7] - x[1] - x[10], x[5] + x[8] - x[2] - x[11]];
    let dp = dot(e1, n);
    e1 = unit([e1[0] - dp * n[0], e1[1] - dp * n[1], e1[2] - dp * n[2]]);
    let e2 = cross(n, e1);
    let c = [(x[0] + x[3] + x[6] + x[9]) / 4.0, (x[1] + x[4] + x[7] + x[10]) / 4.0, (x[2] + x[5] + x[8] + x[11]) / 4.0];
    let (mut xs, mut ys, mut zs, mut warp, mut size) = ([0.0; 4], [0.0; 4], [0.0; 4], 0f64, 0f64);
    for i in 0..4 {
        let r = [x[3 * i] - c[0], x[3 * i + 1] - c[1], x[3 * i + 2] - c[2]];
        xs[i] = dot(r, e1); ys[i] = dot(r, e2); zs[i] = dot(r, n); warp = warp.max(zs[i].abs()); size = size.max(xs[i].abs()).max(ys[i].abs());
    }
    Frame4 { r: [e1[0], e1[1], e1[2], e2[0], e2[1], e2[2], n[0], n[1], n[2]], x: xs, y: ys, c, warp, z: zs, flat: warp <= 1e-9 * size }
}
pub struct Sh4 { pub n: [f64; 4], pub dx: [f64; 4], pub de: [f64; 4], pub j: [f64; 4], pub det: f64, pub nx: [f64; 4], pub ny: [f64; 4] }
pub fn sh4(xi: f64, et: f64, x: &[f64; 4], y: &[f64; 4]) -> Sh4 {
    let (mut n, mut dx, mut de) = ([0.0; 4], [0.0; 4], [0.0; 4]);
    let (mut a, mut b, mut c, mut d) = (0.0, 0.0, 0.0, 0.0);
    for i in 0..4 {
        n[i] = 0.25 * (1.0 + XI[i] * xi) * (1.0 + ET[i] * et); dx[i] = 0.25 * XI[i] * (1.0 + ET[i] * et); de[i] = 0.25 * ET[i] * (1.0 + XI[i] * xi);
        a += dx[i] * x[i]; b += dx[i] * y[i]; c += de[i] * x[i]; d += de[i] * y[i];
    }
    let det = a * d - b * c;
    let (mut nx, mut ny) = ([0.0; 4], [0.0; 4]);
    for i in 0..4 { nx[i] = (d * dx[i] - b * de[i]) / det; ny[i] = (-c * dx[i] + a * de[i]) / det; }
    Sh4 { n, dx, de, j: [a, b, c, d], det, nx, ny }
}
fn tie(xi: f64, et: f64, which: usize, x: &[f64; 4], y: &[f64; 4]) -> [f64; 24] {
    let s = sh4(xi, et, x, y); let mut r = [0.0; 24];
    let d = if which == 1 { s.de } else { s.dx };
    let (jx, jy) = (s.j[2 * which], s.j[2 * which + 1]);
    for i in 0..4 { r[6 * i + 2] = d[i]; r[6 * i + 4] = s.n[i] * jx; r[6 * i + 3] = -s.n[i] * jy; }
    r
}
/// The four rows that carry the shear across the thickness from the middles of the sides (MITC4): along x at the two sides y = 1 and y = -1, along y at x = -1 and x = 1.
pub fn shell_ties(x: &[f64; 4], y: &[f64; 4]) -> [[f64; 24]; 4] { [tie(0.0, 1.0, 0, x, y), tie(0.0, -1.0, 0, x, y), tie(-1.0, 0.0, 1, x, y), tie(1.0, 0.0, 1, x, y)] }
pub struct ShellD { pub dm: [f64; 9], pub db: [f64; 9], pub ks: f64, pub g: f64 }
pub fn shell_d(e: f64, nu: f64, t: f64) -> ShellD {
    let cm = e * t / (1.0 - nu * nu); let cb = cm * t * t / 12.0; let g = e / (2.0 * (1.0 + nu));
    ShellD { dm: [cm, cm * nu, 0.0, cm * nu, cm, 0.0, 0.0, 0.0, cm * (1.0 - nu) / 2.0], db: [cb, cb * nu, 0.0, cb * nu, cb, 0.0, 0.0, 0.0, cb * (1.0 - nu) / 2.0], ks: 5.0 / 6.0 * g * t, g }
}
pub struct ShellK { pub k: Vec<f64>, pub mm: [f64; 16], pub area: f64, pub f: Frame4, pub ok: bool }
pub fn shell_k(x: &[f64], e: f64, nu: f64, t: f64, kd: f64) -> ShellK {
    let f = frame4(x); let (xs, ys) = (f.x, f.y); let d = shell_d(e, nu, t);
    let mut k = vec![0.0; 576]; let mut kma = [0.0; 96]; let mut kaa = [0.0; 16]; let mut tt = [0.0; 72]; let mut mm = [0.0; 16]; let mut area = 0.0;
    let s0 = sh4(0.0, 0.0, &xs, &ys); let (j0, jj0) = (s0.det, s0.j);
    let ga = tie(0.0, 1.0, 0, &xs, &ys); let gc = tie(0.0, -1.0, 0, &xs, &ys); let gb = tie(-1.0, 0.0, 1, &xs, &ys); let gd = tie(1.0, 0.0, 1, &xs, &ys);
    let mut bm = [0.0; 72]; let mut bb = [0.0; 72]; let mut bs = [0.0; 48]; let mut ba = [0.0; 12]; let ds = [d.ks, 0.0, 0.0, d.ks]; let mut rd = [0.0; 24];
    let gpv = gp();
    for g in 0..4 {
        let (xi, et) = (XI[g] * gpv, ET[g] * gpv); let s = sh4(xi, et, &xs, &ys); let w = s.det; let j = s.j;
        bm.fill(0.0); bb.fill(0.0); ba.fill(0.0);
        for i in 0..4 {
            let o = 6 * i;
            bm[o] = s.nx[i]; bm[24 + o + 1] = s.ny[i]; bm[48 + o] = s.ny[i]; bm[48 + o + 1] = s.nx[i];
            bb[o + 4] = s.nx[i]; bb[24 + o + 3] = -s.ny[i]; bb[48 + o + 4] = s.ny[i]; bb[48 + o + 3] = -s.nx[i];
            rd[o] = 0.5 * s.ny[i]; rd[o + 1] = -0.5 * s.nx[i]; rd[o + 5] = s.n[i];
        }
        for i in 0..24 {
            let gx = 0.5 * (1.0 + et) * ga[i] + 0.5 * (1.0 - et) * gc[i]; let ge = 0.5 * (1.0 + xi) * gd[i] + 0.5 * (1.0 - xi) * gb[i];
            bs[i] = (j[3] * gx - j[1] * ge) / w; bs[24 + i] = (-j[2] * gx + j[0] * ge) / w;
        }
        let q = j0 / w; let m1 = -2.0 * xi * q / j0; let m2 = -2.0 * et * q / j0;
        let (d1x, d2x, d1y, d2y) = (jj0[3] * m1, -jj0[1] * m2, -jj0[2] * m1, jj0[0] * m2);
        ba[0] = d1x; ba[1] = d2x; ba[6] = d1y; ba[7] = d2y; ba[8] = d1y; ba[9] = d2y; ba[10] = d1x; ba[11] = d2x;
        btda(&mut k, 24, 24, &bm, &bm, 3, &d.dm, w, &mut tt); btda(&mut k, 24, 24, &bb, &bb, 3, &d.db, w, &mut tt); btda(&mut k, 24, 24, &bs, &bs, 2, &ds, w, &mut tt);
        btda(&mut kma, 24, 4, &bm, &ba, 3, &d.dm, w, &mut tt); btda(&mut kaa, 4, 4, &ba, &ba, 3, &d.dm, w, &mut tt);
        let one = [kd * d.g * t]; btda(&mut k, 24, 24, &rd, &rd, 1, &one, w, &mut tt);
        for i in 0..4 { for jx in 0..4 { mm[i * 4 + jx] += w * s.n[i] * s.n[jx]; } }
        area += w;
    }
    let ok = condense(&mut k, 24, &kma, &mut kaa, 4);
    if !f.flat { arms_k(&mut k, &f.z); }
    rotate(&mut k, 24, &f.r);
    ShellK { k, mm, area, f, ok }
}
/// The area of a shell element, the same sum as in `shell_k`; below zero where the element is badly shaped.
pub fn shell_area(x: &[f64]) -> f64 {
    let f = frame4(x); let gpv = gp(); let mut area = 0.0;
    for g in 0..4 { let w = sh4(XI[g] * gpv, ET[g] * gpv, &f.x, &f.y).det; if !(w > 0.0) { return -1.0; } area += w; }
    area
}
/// The same shell stiffness as `shell_k`, several times faster: a flat element keeps its movements in the plane (with the turn about
/// the normal) apart from its bending, so two 12 x 12 tables are worked out in place of one of 24 x 24 full of zeros, and only
/// one half of the symmetric result is turned to the global axes. The sums are taken in another order, so the numbers differ
/// from `shell_k` in their last digits: it serves the sparse and iterative solvers and leaves the profile solver its bit-for-bit results.
/// `k`: 24 x 24, row by row. Returns (usable, warp).
pub fn shell_k_fast(x: &[f64], e: f64, nu: f64, t: f64, kd: f64, k: &mut [f64]) -> (bool, f64) {
    let f = frame4(x); let (xs, ys) = (f.x, f.y); let d = shell_d(e, nu, t); let gpv = gp();
    let s0 = sh4(0.0, 0.0, &xs, &ys); let (j0, jj0) = (s0.det, s0.j);
    let ga = tie(0.0, 1.0, 0, &xs, &ys); let gc = tie(0.0, -1.0, 0, &xs, &ys); let gb = tie(-1.0, 0.0, 1, &xs, &ys); let gd = tie(1.0, 0.0, 1, &xs, &ys);
    // in the plane: u, v and the turn about the normal of every corner; across it: w and the two turns. The upper halves are summed.
    let mut kp = [[0.0f64; 12]; 12]; let mut kb = [[0.0f64; 12]; 12]; let mut kma = [[0.0f64; 4]; 12]; let mut kaa = [0.0f64; 16];
    let (dm0, dm1, dm2) = (d.dm[0], d.dm[1], d.dm[8]); let (db0, db1, db2) = (d.db[0], d.db[1], d.db[8]);
    for g in 0..4 {
        let (xi, et) = (XI[g] * gpv, ET[g] * gpv); let s = sh4(xi, et, &xs, &ys); let w = s.det; let j = s.j;
        let (mut rd, mut sx, mut sy) = ([0.0f64; 12], [0.0f64; 12], [0.0f64; 12]);
        for i in 0..4 { rd[3 * i] = 0.5 * s.ny[i]; rd[3 * i + 1] = -0.5 * s.nx[i]; rd[3 * i + 2] = s.n[i]; }
        for i in 0..4 { for c in 0..3 {
            let q = 6 * i + 2 + c; let gx = 0.5 * (1.0 + et) * ga[q] + 0.5 * (1.0 - et) * gc[q]; let ge = 0.5 * (1.0 + xi) * gd[q] + 0.5 * (1.0 - xi) * gb[q];
            sx[3 * i + c] = (j[3] * gx - j[1] * ge) / w; sy[3 * i + c] = (-j[2] * gx + j[0] * ge) / w;
        } }
        let (wd, ws) = (w * kd * d.g * t, w * d.ks); let (m0, m1, m2) = (w * dm0, w * dm1, w * dm2); let (b0, b1, b2) = (w * db0, w * db1, w * db2);
        for a in 0..4 {
            let (nx, ny) = (s.nx[a], s.ny[a]); let (axx, axy, ayx, ayy, asx, asy) = (m0 * nx, m1 * nx, m1 * ny, m0 * ny, m2 * ny, m2 * nx);
            // the turn about x bends along y with a minus sign, the turn about y along x
            let (bxx, bxy, byx, byy, bsx, bsy) = (b0 * nx, b1 * nx, b1 * ny, b0 * ny, b2 * ny, b2 * nx);
            for b in a..4 {
                let (px, py) = (s.nx[b], s.ny[b]); let (r, c) = (3 * a, 3 * b);
                kp[r][c] += axx * px + asx * py; kp[r][c + 1] += axy * py + asx * px; kp[r + 1][c] += ayx * px + asy * py; kp[r + 1][c + 1] += ayy * py + asy * px;
                kb[r + 1][c + 1] += byy * py + bsy * px; kb[r + 1][c + 2] -= byx * px + bsy * py; kb[r + 2][c + 1] -= bxy * py + bsx * px; kb[r + 2][c + 2] += bxx * px + bsx * py;
            }
        }
        for r in 0..12 {
            let (fd, fx, fy) = (wd * rd[r], ws * sx[r], ws * sy[r]);
            for c in r..12 { kp[r][c] += fd * rd[c]; kb[r][c] += fx * sx[c] + fy * sy[c]; }
        }
        // the four extra shapes of the membrane: strains (d1, 0, s1), (d2, 0, s2), (0, e1, t1), (0, e2, t2)
        let q = j0 / w; let q1 = -2.0 * xi * q / j0; let q2 = -2.0 * et * q / j0; let (d1x, d2x, d1y, d2y) = (jj0[3] * q1, -jj0[1] * q2, -jj0[2] * q1, jj0[0] * q2);
        let ba = [[d1x, 0.0, d1y], [d2x, 0.0, d2y], [0.0, d1y, d1x], [0.0, d2y, d2x]];
        for h in 0..4 {
            let (sa, sb, sc) = (m0 * ba[h][0] + m1 * ba[h][1], m1 * ba[h][0] + m0 * ba[h][1], m2 * ba[h][2]);
            for a in 0..4 { kma[3 * a][h] += s.nx[a] * sa + s.ny[a] * sc; kma[3 * a + 1][h] += s.ny[a] * sb + s.nx[a] * sc; }
            for i in 0..4 { kaa[i * 4 + h] += ba[i][0] * sa + ba[i][1] * sb + ba[i][2] * sc; }
        }
    }
    // take the extra shapes out: with Kaa = L L' and Y = Kma L'^-1, K -= Y Y'
    if !chol(&mut kaa, 4) { return (false, f.warp); }
    for r in 0..12 { if r % 3 == 2 { continue; } let y = &mut kma[r]; for h in 0..4 { let mut v = y[h]; for q in 0..h { v -= kaa[h * 4 + q] * y[q]; } y[h] = v / kaa[h * 4 + h]; } }
    for r in 0..12 { if r % 3 == 2 { continue; } let yr = kma[r]; for c in r..12 { let yc = &kma[c]; kp[r][c] -= yr[0] * yc[0] + yr[1] * yc[1] + yr[2] * yc[2] + yr[3] * yc[3]; } }
    for r in 0..12 { for c in 0..r { kp[r][c] = kp[c][r]; kb[r][c] = kb[c][r]; } }
    let r = &f.r; let ax = [[r[0], r[1], r[2]], [r[3], r[4], r[5]], [r[6], r[7], r[8]]];
    if f.flat {
        for a in 0..4 { for b in a..4 {
            let (p, q) = (3 * a, 3 * b);
            // movements against movements, movements against turns, turns against movements, turns against turns, in the element's axes
            let mm = [[kp[p][q], kp[p][q + 1], 0.0], [kp[p + 1][q], kp[p + 1][q + 1], 0.0], [0.0, 0.0, kb[p][q]]];
            let mt = [[0.0, 0.0, kp[p][q + 2]], [0.0, 0.0, kp[p + 1][q + 2]], [kb[p][q + 1], kb[p][q + 2], 0.0]];
            let tm = [[0.0, 0.0, kb[p + 1][q]], [0.0, 0.0, kb[p + 2][q]], [kp[p + 2][q], kp[p + 2][q + 1], 0.0]];
            let tt = [[kb[p + 1][q + 1], kb[p + 1][q + 2], 0.0], [kb[p + 2][q + 1], kb[p + 2][q + 2], 0.0], [0.0, 0.0, kp[p + 2][q + 2]]];
            turn3(&mm, &ax, k, 6 * a, 6 * b); turn3(&mt, &ax, k, 6 * a, 6 * b + 3); turn3(&tm, &ax, k, 6 * a + 3, 6 * b); turn3(&tt, &ax, k, 6 * a + 3, 6 * b + 3);
        } }
    } else {
        k[..576].fill(0.0);
        const IN: [usize; 3] = [0, 1, 5]; const ACROSS: [usize; 3] = [2, 3, 4];
        for a in 0..4 { for c in 0..3 { for b in 0..4 { for h in 0..3 { k[(6 * a + IN[c]) * 24 + 6 * b + IN[h]] = kp[3 * a + c][3 * b + h]; k[(6 * a + ACROSS[c]) * 24 + 6 * b + ACROSS[h]] = kb[3 * a + c][3 * b + h]; } } } }
        arms_k(k, &f.z); let mut l = [0.0f64; 576]; l.copy_from_slice(&k[..576]);
        for a in 0..8 { for b in a..8 { let mut m = [[0.0; 3]; 3]; for i in 0..3 { for j in 0..3 { m[i][j] = l[(3 * a + i) * 24 + 3 * b + j]; } } turn3(&m, &ax, k, 3 * a, 3 * b); } }
    }
    for i in 0..24 { for j in 0..i { k[i * 24 + j] = k[j * 24 + i]; } }
    (true, f.warp)
}
/// k at (o, p) = R' m R for one 3 x 3 block, R with the local axes in its rows.
#[inline(always)]
fn turn3(m: &[[f64; 3]; 3], r: &[[f64; 3]; 3], k: &mut [f64], o: usize, p: usize) {
    let mut t = [[0.0f64; 3]; 3];
    for i in 0..3 { for j in 0..3 { t[i][j] = m[i][0] * r[0][j] + m[i][1] * r[1][j] + m[i][2] * r[2][j]; } }
    for i in 0..3 { let row = &mut k[(o + i) * 24 + p..(o + i) * 24 + p + 3]; for j in 0..3 { row[j] = r[0][i] * t[0][j] + r[1][i] * t[1][j] + r[2][i] * t[2][j]; } }
}
/// Membrane forces N, moments M, shear Q at the element centre (local axes) and the axes R.
pub fn shell_centre(x: &[f64], ue: &[f64], e: f64, nu: f64, t: f64) -> ([f64; 3], [f64; 3], [f64; 2], [f64; 9]) {
    let f = frame4(x); let r = f.r; let s = sh4(0.0, 0.0, &f.x, &f.y); let d = shell_d(e, nu, t); let mut ul = [0.0; 24];
    for i in 0..8 { for kk in 0..3 { ul[3 * i + kk] = r[3 * kk] * ue[3 * i] + r[3 * kk + 1] * ue[3 * i + 1] + r[3 * kk + 2] * ue[3 * i + 2]; } }
    if !f.flat { arms_u(&mut ul, &f.z); }
    let (mut ev, mut c) = ([0.0; 3], [0.0; 3]);
    for i in 0..4 {
        let o = 6 * i;
        ev[0] += s.nx[i] * ul[o]; ev[1] += s.ny[i] * ul[o + 1]; ev[2] += s.ny[i] * ul[o] + s.nx[i] * ul[o + 1];
        c[0] += s.nx[i] * ul[o + 4]; c[1] -= s.ny[i] * ul[o + 3]; c[2] += s.ny[i] * ul[o + 4] - s.nx[i] * ul[o + 3];
    }
    let ga = tie(0.0, 1.0, 0, &f.x, &f.y); let gc = tie(0.0, -1.0, 0, &f.x, &f.y); let gb = tie(-1.0, 0.0, 1, &f.x, &f.y); let gd = tie(1.0, 0.0, 1, &f.x, &f.y);
    let (mut gx, mut ge) = (0.0, 0.0);
    for i in 0..24 { gx += 0.5 * (ga[i] + gc[i]) * ul[i]; ge += 0.5 * (gb[i] + gd[i]) * ul[i]; }
    let (j, dm, db) = (s.j, d.dm, d.db);
    ([dm[0] * ev[0] + dm[1] * ev[1], dm[3] * ev[0] + dm[4] * ev[1], dm[8] * ev[2]],
     [db[0] * c[0] + db[1] * c[1], db[3] * c[0] + db[4] * c[1], db[8] * c[2]],
     [d.ks * (j[3] * gx - j[1] * ge) / s.det, d.ks * (-j[2] * gx + j[0] * ge) / s.det], r)
}

/* ---------- brick ---------- */
const SG: [[f64; 3]; 8] = [[-1., -1., -1.], [1., -1., -1.], [1., 1., -1.], [-1., 1., -1.], [-1., -1., 1.], [1., -1., 1.], [1., 1., 1.], [-1., 1., 1.]];
pub struct Sh8 { pub n: [f64; 8], pub det: f64, pub inv: [f64; 9], pub g: [[f64; 8]; 3] }
pub fn sh8(p: [f64; 3], x: &[f64]) -> Sh8 {
    let mut n = [0.0; 8]; let mut d = [[0.0; 8]; 3]; let mut j = [0.0; 9];
    for i in 0..8 {
        let a = 1.0 + SG[i][0] * p[0]; let b = 1.0 + SG[i][1] * p[1]; let e = 1.0 + SG[i][2] * p[2];
        n[i] = 0.125 * a * b * e; d[0][i] = 0.125 * SG[i][0] * b * e; d[1][i] = 0.125 * SG[i][1] * a * e; d[2][i] = 0.125 * SG[i][2] * a * b;
        for k in 0..3 { for c in 0..3 { j[k * 3 + c] += d[k][i] * x[3 * i + c]; } }
    }
    let det = j[0] * (j[4] * j[8] - j[5] * j[7]) - j[1] * (j[3] * j[8] - j[5] * j[6]) + j[2] * (j[3] * j[7] - j[4] * j[6]);
    let inv = [(j[4] * j[8] - j[5] * j[7]) / det, (j[2] * j[7] - j[1] * j[8]) / det, (j[1] * j[5] - j[2] * j[4]) / det,
        (j[5] * j[6] - j[3] * j[8]) / det, (j[0] * j[8] - j[2] * j[6]) / det, (j[2] * j[3] - j[0] * j[5]) / det,
        (j[3] * j[7] - j[4] * j[6]) / det, (j[1] * j[6] - j[0] * j[7]) / det, (j[0] * j[4] - j[1] * j[3]) / det];
    let mut g = [[0.0; 8]; 3];
    for i in 0..8 { for c in 0..3 { g[c][i] = inv[c * 3] * d[0][i] + inv[c * 3 + 1] * d[1][i] + inv[c * 3 + 2] * d[2][i]; } }
    Sh8 { n, det, inv, g }
}
pub fn solid_d(e: f64, nu: f64) -> [f64; 36] {
    let l = e * nu / ((1.0 + nu) * (1.0 - 2.0 * nu)); let mu = e / (2.0 * (1.0 + nu)); let mut d = [0.0; 36];
    for i in 0..3 { for j in 0..3 { d[i * 6 + j] = l; } d[i * 7] += 2.0 * mu; d[(i + 3) * 7] = mu; }
    d
}
fn bmat(b: &mut [f64], n: usize, g: &[[f64; 8]; 3]) {
    b.fill(0.0); let w = 3 * n;
    for i in 0..n {
        let o = 3 * i; let (gx, gy, gz) = (g[0][i], g[1][i], g[2][i]);
        b[o] = gx; b[w + o + 1] = gy; b[2 * w + o + 2] = gz; b[3 * w + o] = gy; b[3 * w + o + 1] = gx; b[4 * w + o + 1] = gz; b[4 * w + o + 2] = gy; b[5 * w + o] = gz; b[5 * w + o + 2] = gx;
    }
}
pub struct SolidK { pub k: Vec<f64>, pub mm: [f64; 64], pub vol: f64, pub ok: bool }
pub fn solid_k(x: &[f64], e: f64, nu: f64) -> SolidK {
    let d = solid_d(e, nu); let mut k = vec![0.0; 576]; let mut kua = [0.0; 216]; let mut kaa = [0.0; 81]; let mut mm = [0.0; 64]; let mut t = [0.0; 144]; let mut vol = 0.0;
    let s0 = sh8([0.0; 3], x); let mut b = [0.0; 144]; let mut ga = [0.0; 54]; let gpv = gp();
    for g in 0..8 {
        let p = [SG[g][0] * gpv, SG[g][1] * gpv, SG[g][2] * gpv]; let s = sh8(p, x); let w = s.det; let q = s0.det / w;
        let mut dm = [[0.0; 8]; 3];
        for c in 0..3 { for i in 0..3 { dm[c][i] = s0.inv[c * 3 + i] * (-2.0 * p[i]) * q; } }
        bmat(&mut b, 8, &s.g); bmat(&mut ga, 3, &dm);
        btda(&mut k, 24, 24, &b, &b, 6, &d, w, &mut t); btda(&mut kua, 24, 9, &b, &ga, 6, &d, w, &mut t); btda(&mut kaa, 9, 9, &ga, &ga, 6, &d, w, &mut t);
        for i in 0..8 { for j in 0..8 { mm[i * 8 + j] += w * s.n[i] * s.n[j]; } }
        vol += w;
    }
    let ok = condense(&mut k, 24, &kua, &mut kaa, 9);
    SolidK { k, mm, vol, ok }
}
/// The same brick stiffness as `solid_k`, several times faster: block by block from the gradients of the shape functions
/// (for a pair of nodes with gradients a and b the 3 x 3 block is lambda a b' + mu b a' + mu (a.b) I) in place of the full
/// B' D B products. The sums are taken in another order, so the numbers differ from `solid_k` in their last digits:
/// it serves the iterative solvers, which stop at a tolerance anyway, and leaves the profile solver its bit-for-bit results.
/// `k`: 24 x 24, row major. Returns false for an element too badly shaped to use.
pub fn solid_k_fast(x: &[f64], e: f64, nu: f64, k: &mut [f64]) -> bool {
    let l = e * nu / ((1.0 + nu) * (1.0 - 2.0 * nu)); let mu = e / (2.0 * (1.0 + nu));
    let s0 = sh8([0.0; 3], x); let gpv = gp();
    let mut kf = [0.0f64; 33 * 33];   // the 8 nodes then the 3 incompatible shapes; blocks on and above the diagonal
    for g in 0..8 {
        let p = [SG[g][0] * gpv, SG[g][1] * gpv, SG[g][2] * gpv]; let s = sh8(p, x); let w = s.det; let q = s0.det / w;
        let mut gr = [[0.0f64; 3]; 11];
        for i in 0..8 { gr[i] = [s.g[0][i], s.g[1][i], s.g[2][i]]; }
        for i in 0..3 { for c in 0..3 { gr[8 + i][c] = s0.inv[c * 3 + i] * (-2.0 * p[i]) * q; } }
        let (wl, wm) = (w * l, w * mu);
        for a in 0..11 {
            let ga = gr[a]; let la = [wl * ga[0], wl * ga[1], wl * ga[2]]; let ma = [wm * ga[0], wm * ga[1], wm * ga[2]];
            for b in a..11 {
                let gb = gr[b]; let o = 3 * a * 33 + 3 * b; let dot = ma[0] * gb[0] + ma[1] * gb[1] + ma[2] * gb[2];
                for i in 0..3 { let row = &mut kf[o + i * 33..o + i * 33 + 3]; for j in 0..3 { row[j] += la[i] * gb[j] + ma[j] * gb[i]; } row[i] += dot; }
            }
        }
    }
    // take the incompatible shapes out: K -= Kua inv(Kaa) Kua'
    let mut kaa = [0.0f64; 81];
    for i in 0..9 { for j in i..9 { let v = kf[(24 + i) * 33 + 24 + j]; kaa[i * 9 + j] = v; kaa[j * 9 + i] = v; } }
    if !chol(&mut kaa, 9) { return false; }
    let mut sol = [0.0f64; 9 * 24];
    for j in 0..24 { for i in 0..9 { sol[i * 24 + j] = kf[j * 33 + 24 + i]; } chol_solve(&kaa, 9, &mut sol, j, 24); }
    for i in 0..24 {
        let mut row = [0.0f64; 24];
        for kk in 0..9 { let a = kf[i * 33 + 24 + kk]; let sr = &sol[kk * 24..kk * 24 + 24]; for j in i..24 { row[j] += a * sr[j]; } }
        for j in i..24 { let v = kf[i * 33 + j] - row[j]; k[i * 24 + j] = v; k[j * 24 + i] = v; }
    }
    true
}
pub fn solid_centre(x: &[f64], ue: &[f64], e: f64, nu: f64) -> [f64; 6] {
    let s = sh8([0.0; 3], x); let d = solid_d(e, nu); let mut ev = [0.0; 6]; let mut out = [0.0; 6];
    for i in 0..8 {
        let (gx, gy, gz) = (s.g[0][i], s.g[1][i], s.g[2][i]); let (u, v, w) = (ue[3 * i], ue[3 * i + 1], ue[3 * i + 2]);
        ev[0] += gx * u; ev[1] += gy * v; ev[2] += gz * w; ev[3] += gy * u + gx * v; ev[4] += gz * v + gy * w; ev[5] += gz * u + gx * w;
    }
    for i in 0..6 { let mut a = 0.0; for j in 0..6 { a += d[i * 6 + j] * ev[j]; } out[i] = a; }
    out
}

/// The shell's table of integrals of Ni Nj alone, the same sums as in shell_k.
pub fn shell_mm(x: &[f64]) -> [f64; 16] {
    let f = frame4(x); let mut mm = [0.0; 16]; let gpv = gp();
    for g in 0..4 { let s = sh4(XI[g] * gpv, ET[g] * gpv, &f.x, &f.y); let w = s.det; for i in 0..4 { for j in 0..4 { mm[i * 4 + j] += w * s.n[i] * s.n[j]; } } }
    mm
}
/// The brick's table of integrals of Ni Nj alone, the same sums as in solid_k.
pub fn solid_mm(x: &[f64]) -> [f64; 64] {
    let mut mm = [0.0; 64]; let gpv = gp();
    for g in 0..8 { let p = [SG[g][0] * gpv, SG[g][1] * gpv, SG[g][2] * gpv]; let s = sh8(p, x); let w = s.det; for i in 0..8 { for j in 0..8 { mm[i * 8 + j] += w * s.n[i] * s.n[j]; } } }
    mm
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn fast_shell_matches() {
        // a square, a flat trapezium turned in space, and one with its corners off its plane; thick, thin and very thin
        let sq = [0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 1.0, 0.0, 0.0, 1.0, 0.0f64];
        let trap: Vec<f64> = [[0.0, 0.0], [2.0, 0.1], [1.6, 0.9], [0.2, 0.7]].iter().flat_map(|p| [0.6 * p[0] - 0.8 * p[1] * 0.6, 0.8 * p[0] + 0.6 * p[1] * 0.6, p[1] * 0.8 + 3.0]).collect();
        let mut warped = trap.clone(); warped[2] += 0.05; warped[8] += 0.07; warped[4] -= 0.03;
        for x in [sq.to_vec(), trap, warped] { for t in [0.2, 0.01, 0.0005] {
            let a = shell_k(&x, 210e9, 0.3, t, 0.02); let mut k = vec![0.0; 576]; let (ok, warp) = shell_k_fast(&x, 210e9, 0.3, t, 0.02, &mut k);
            assert!(a.ok && ok && warp == a.f.warp);
            let top = a.k.iter().fold(0f64, |m, v| m.max(v.abs())); let d = a.k.iter().zip(k.iter()).fold(0f64, |m, (p, q)| m.max((p - q).abs()));
            assert!(d <= 1e-12 * top, "difference {:e} of {:e}", d, top);
        } }
    }
    #[test]
    fn fast_brick_matches() {
        // a cube, a stretched brick and a skewed one
        let cube = [0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 1.0, 0.0, 1.0, 1.0, 1.0, 1.0, 0.0, 1.0, 1.0f64];
        let mut cases = vec![cube.to_vec()];
        cases.push(cube.iter().enumerate().map(|(i, v)| v * [8.0, 1.0, 0.3][i % 3] + 5.0).collect());
        cases.push(cube.iter().enumerate().map(|(i, v)| v + 0.17 * ((i * 7 % 5) as f64 - 2.0) / 2.0 + 0.2 * cube[(i / 3) * 3 + (i + 1) % 3]).collect());
        for x in cases {
            let a = solid_k(&x, 210e9, 0.3); let mut k = vec![0.0; 576];
            assert!(a.ok && solid_k_fast(&x, 210e9, 0.3, &mut k));
            let top = a.k.iter().fold(0f64, |m, v| m.max(v.abs()));
            let d = a.k.iter().zip(k.iter()).fold(0f64, |m, (p, q)| m.max((p - q).abs()));
            assert!(d <= 1e-11 * top, "difference {:e} of {:e}", d, top);
        }
    }
}
