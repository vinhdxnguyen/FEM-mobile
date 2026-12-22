//! The layered shell: the flat four-node element of `elem3s.rs` with the stiffness of a laminate in place of one material.
//! Its layers may lie anywhere from the plane of the nodes, so that a skin can keep its nodes on the outer face: stretching and
//! bending are then coupled (the table B below), and the 24 unknowns are worked out together.
use crate::dense::{chol, chol_solve};
use crate::elem3s::{arms_k, arms_u, btda, frame4, rotate, sh4, shell_ties, Frame4, ShellK};

/// Numbers a laminate takes in the list that the page sends.
pub const LAM: usize = 20;
/// One laminate, in its own axes: 1 along `dir` as far as it lies in the plane of the element, 2 across it. The layers are
/// orthotropic along these axes, so the terms that couple a pull with a shear are zero. a, b, d: 11 12 22 66 of the
/// membrane, coupling and bending tables about the plane of the nodes (z along the element's normal); s: the shear
/// stiffness across the thickness, 13 and 23; mt, mr: mass per area on the movements and on the turns.
#[derive(Clone, Debug)]
pub struct Lam { pub a: [f64; 4], pub b: [f64; 4], pub d: [f64; 4], pub s: [f64; 2], pub mt: f64, pub mr: f64, pub dir: [f64; 3] }
impl Lam {
    pub fn read(v: &[f64]) -> Lam { let q = |o: usize| [v[o], v[o + 1], v[o + 2], v[o + 3]]; Lam { a: q(0), b: q(4), d: q(8), s: [v[12], v[13]], mt: v[14], mr: v[15], dir: [v[16], v[17], v[18]] } }
    /// cosine and sine of the angle from the element's own x axis to axis 1
    pub fn angle(&self, r: &[f64; 9]) -> (f64, f64) {
        let c = self.dir[0] * r[0] + self.dir[1] * r[1] + self.dir[2] * r[2]; let s = self.dir[0] * r[3] + self.dir[1] * r[4] + self.dir[2] * r[5]; let h = c.hypot(s);
        if h > 1e-9 { (c / h, s / h) } else { (1.0, 0.0) }
    }
    /// The 6 x 6 table of forces and moments against strains and curvatures in the element's axes, and the 2 x 2 of the shear.
    pub fn tables(&self, r: &[f64; 9]) -> ([f64; 36], [f64; 4]) {
        let (c, s) = self.angle(r); let t = [c * c, s * s, c * s, s * s, c * c, -c * s, -2.0 * c * s, 2.0 * c * s, c * c - s * s];
        let turn = |q: &[f64; 4]| {
            let m = [q[0], q[1], 0.0, q[1], q[2], 0.0, 0.0, 0.0, q[3]]; let mut mt = [0.0; 9]; let mut o = [0.0; 9];
            for i in 0..3 { for j in 0..3 { for k in 0..3 { mt[i * 3 + j] += m[i * 3 + k] * t[k * 3 + j]; } } }
            for i in 0..3 { for j in 0..3 { for k in 0..3 { o[i * 3 + j] += t[k * 3 + i] * mt[k * 3 + j]; } } }
            o
        };
        let (a, b, d) = (turn(&self.a), turn(&self.b), turn(&self.d)); let mut out = [0.0; 36];
        for i in 0..3 { for j in 0..3 { out[i * 6 + j] = a[i * 3 + j]; out[i * 6 + 3 + j] = b[i * 3 + j]; out[(i + 3) * 6 + j] = b[i * 3 + j]; out[(i + 3) * 6 + 3 + j] = d[i * 3 + j]; } }
        let (s1, s2) = (self.s[0], self.s[1]); let off = c * s * (s1 - s2);
        (out, [c * c * s1 + s * s * s2, off, off, s * s * s1 + c * c * s2])
    }
    /// The three membrane forces and three moments, in the element's axes, that hold an even strain e in every direction of the plane.
    pub fn swell(&self, r: &[f64; 9]) -> [f64; 6] { let (t, _) = self.tables(r); let mut o = [0.0; 6]; for i in 0..6 { o[i] = t[i * 6] + t[i * 6 + 1]; } o }
}
/// The rows of the strains at one point: membrane and bending (6 x 24), the four extra membrane shapes (6 x 4), the shear (2 x 24), the turn about the normal, the shape functions and the weight.
pub struct Rows { pub b: [f64; 144], pub ba: [f64; 24], pub bs: [f64; 48], pub rd: [f64; 24], pub n: [f64; 4], pub w: f64 }
pub fn rows(f: &Frame4, xi: f64, et: f64, extra: bool) -> Rows {
    let (xs, ys) = (&f.x, &f.y); let s = sh4(xi, et, xs, ys); let w = s.det; let j = s.j; let t = shell_ties(xs, ys);
    let mut o = Rows { b: [0.0; 144], ba: [0.0; 24], bs: [0.0; 48], rd: [0.0; 24], n: s.n, w };
    for i in 0..4 {
        let q = 6 * i;
        o.b[q] = s.nx[i]; o.b[24 + q + 1] = s.ny[i]; o.b[48 + q] = s.ny[i]; o.b[48 + q + 1] = s.nx[i];
        o.b[72 + q + 4] = s.nx[i]; o.b[96 + q + 3] = -s.ny[i]; o.b[120 + q + 4] = s.ny[i]; o.b[120 + q + 3] = -s.nx[i];
        o.rd[q] = 0.5 * s.ny[i]; o.rd[q + 1] = -0.5 * s.nx[i]; o.rd[q + 5] = s.n[i];
    }
    for i in 0..24 {
        let gx = 0.5 * (1.0 + et) * t[0][i] + 0.5 * (1.0 - et) * t[1][i]; let ge = 0.5 * (1.0 + xi) * t[3][i] + 0.5 * (1.0 - xi) * t[2][i];
        o.bs[i] = (j[3] * gx - j[1] * ge) / w; o.bs[24 + i] = (-j[2] * gx + j[0] * ge) / w;
    }
    if extra {
        let s0 = sh4(0.0, 0.0, xs, ys); let (j0, jj0) = (s0.det, s0.j); let q = j0 / w; let m1 = -2.0 * xi * q / j0; let m2 = -2.0 * et * q / j0;
        let (d1x, d2x, d1y, d2y) = (jj0[3] * m1, -jj0[1] * m2, -jj0[2] * m1, jj0[0] * m2);
        o.ba[0] = d1x; o.ba[1] = d2x; o.ba[6] = d1y; o.ba[7] = d2y; o.ba[8] = d1y; o.ba[9] = d2y; o.ba[10] = d1x; o.ba[11] = d2x;
    }
    o
}
const XI: [f64; 4] = [-1.0, 1.0, 1.0, -1.0];
const ET: [f64; 4] = [-1.0, -1.0, 1.0, 1.0];
/// The stiffness (24 x 24, global axes) into `k`. Returns (usable, warp, the frame, the area).
pub fn lam_k(x: &[f64], l: &Lam, kd: f64, k: &mut [f64]) -> (bool, Frame4, f64) {
    let f = frame4(x); let (c, cs) = l.tables(&f.r); let gpv = 1.0 / 3f64.sqrt(); let k = &mut k[..576]; k.fill(0.0);
    let mut kua = [0.0; 96]; let mut kaa = [0.0; 16]; let mut t = [0.0; 144]; let mut area = 0.0; let drill = [kd * l.a[3]];
    for g in 0..4 {
        let r = rows(&f, XI[g] * gpv, ET[g] * gpv, true); let w = r.w; if !(w > 0.0) { return (false, f, 0.0); }
        // C B once, then the upper half of B' C B
        let mut cb = [0.0f64; 144];
        for i in 0..6 { for m in 0..6 { let v = c[i * 6 + m] * w; if v == 0.0 { continue; } for j in 0..24 { cb[i * 24 + j] += v * r.b[m * 24 + j]; } } }
        for m in 0..6 { for i in 0..24 { let v = r.b[m * 24 + i]; if v == 0.0 { continue; } for j in i..24 { k[i * 24 + j] += v * cb[m * 24 + j]; } } }
        let mut sb = [0.0f64; 48];
        for i in 0..2 { for j in 0..24 { sb[i * 24 + j] = w * (cs[i * 2] * r.bs[j] + cs[i * 2 + 1] * r.bs[24 + j]); } }
        for i in 0..24 { let (p, q, d) = (r.bs[i], r.bs[24 + i], drill[0] * w * r.rd[i]); for j in i..24 { k[i * 24 + j] += p * sb[j] + q * sb[24 + j] + d * r.rd[j]; } }
        btda(&mut kua, 24, 4, &r.b, &r.ba, 6, &c, w, &mut t); btda(&mut kaa, 4, 4, &r.ba, &r.ba, 6, &c, w, &mut t);
        area += w;
    }
    if !chol(&mut kaa, 4) { return (false, f, area); }
    let mut s = [0.0; 96]; for j in 0..24 { for i in 0..4 { s[i * 24 + j] = kua[j * 4 + i]; } chol_solve(&kaa, 4, &mut s, j, 24); }
    for i in 0..24 { for q in 0..4 { let a = kua[i * 4 + q]; if a != 0.0 { for j in i..24 { k[i * 24 + j] -= a * s[q * 24 + j]; } } } }
    for i in 0..24 { for j in 0..i { k[i * 24 + j] = k[j * 24 + i]; } }
    if !f.flat { arms_k(k, &f.z); }
    rotate(k, 24, &f.r);
    (true, f, area)
}
/// The same with the table of the integrals of Ni Nj, as `elem3s::shell_k` gives it.
pub fn lam_whole(x: &[f64], l: &Lam, kd: f64) -> ShellK { let mut k = vec![0.0; 576]; let (ok, f, area) = lam_k(x, l, kd, &mut k); ShellK { k, mm: crate::elem3s::shell_mm(x), area, f, ok } }
/// Membrane forces and moments at the centre of the element, in its own axes, for global nodal values ue.
pub fn lam_centre(x: &[f64], ue: &[f64], l: &Lam) -> [f64; 6] {
    let f = frame4(x); let r = f.r; let mut ul = [0.0; 24]; let q = rows(&f, 0.0, 0.0, false); let (c, _) = l.tables(&r);
    for i in 0..8 { for k in 0..3 { ul[3 * i + k] = r[3 * k] * ue[3 * i] + r[3 * k + 1] * ue[3 * i + 1] + r[3 * k + 2] * ue[3 * i + 2]; } }
    if !f.flat { arms_u(&mut ul, &f.z); }
    let mut e = [0.0; 6]; for i in 0..6 { for j in 0..24 { e[i] += q.b[i * 24 + j] * ul[j]; } }
    let mut o = [0.0; 6]; for i in 0..6 { for j in 0..6 { o[i] += c[i * 6 + j] * e[j]; } } o
}
/// The nodal forces (24, global axes) of a laminate that would swell by th[i] at its nodes in every direction of its plane, the extra shapes' share taken off.
pub fn lam_swell(x: &[f64], l: &Lam, th: &[f64]) -> [f64; 24] {
    let f = frame4(x); let r = f.r; let (c, _) = l.tables(&r); let n0 = l.swell(&r); let gpv = 1.0 / 3f64.sqrt();
    let mut fl = [0.0; 24]; let mut fa = [0.0; 4]; let mut kua = [0.0; 96]; let mut kaa = [0.0; 16]; let mut t = [0.0; 144];
    for g in 0..4 {
        let q = rows(&f, XI[g] * gpv, ET[g] * gpv, true); let mut e = 0.0; for i in 0..4 { e += q.n[i] * th[i]; } let w = q.w * e;
        for m in 0..6 { for j in 0..24 { fl[j] += w * n0[m] * q.b[m * 24 + j]; } for j in 0..4 { fa[j] += w * n0[m] * q.ba[m * 4 + j]; } }
        btda(&mut kua, 24, 4, &q.b, &q.ba, 6, &c, q.w, &mut t); btda(&mut kaa, 4, 4, &q.ba, &q.ba, 6, &c, q.w, &mut t);
    }
    if chol(&mut kaa, 4) { chol_solve(&kaa, 4, &mut fa, 0, 1); for i in 0..24 { for q in 0..4 { fl[i] -= kua[i * 4 + q] * fa[q]; } } }
    if !f.flat { for a in 0..4 { let o = 6 * a; fl[o + 4] -= f.z[a] * fl[o]; fl[o + 3] += f.z[a] * fl[o + 1]; } }
    let mut o = [0.0; 24];
    for i in 0..8 { for k in 0..3 { o[3 * i + k] = r[k] * fl[3 * i] + r[3 + k] * fl[3 * i + 1] + r[6 + k] * fl[3 * i + 2]; } }
    o
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::elem3s::{shell_centre, shell_k};
    fn plain(e: f64, nu: f64, t: f64, h: f64, dir: [f64; 3]) -> Lam {   // one isotropic layer whose middle lies h along the normal
        let q = e / (1.0 - nu * nu); let v = [q, q * nu, q, q * (1.0 - nu) / 2.0]; let m = |k: f64| [v[0] * k, v[1] * k, v[2] * k, v[3] * k];
        let g = 5.0 / 6.0 * e / (2.0 * (1.0 + nu)) * t; Lam { a: m(t), b: m(t * h), d: m(t * t * t / 12.0 + t * h * h), s: [g, g], mt: t, mr: 0.0, dir }
    }
    fn quads() -> Vec<Vec<f64>> {
        let sq = vec![0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 1.0, 0.0, 0.0, 1.0, 0.0f64];
        let trap: Vec<f64> = [[0.0, 0.0], [2.0, 0.1], [1.6, 0.9], [0.2, 0.7]].iter().flat_map(|p| [0.6 * p[0] - 0.8 * p[1] * 0.6, 0.8 * p[0] + 0.6 * p[1] * 0.6, p[1] * 0.8 + 3.0]).collect();
        let mut warped = trap.clone(); warped[2] += 0.05; warped[8] += 0.07; warped[4] -= 0.03; vec![sq, trap, warped]
    }
    #[test]
    fn one_layer_is_the_plain_shell() {
        for x in quads() { for t in [0.2, 0.01] { for dir in [[1.0, 0.0, 0.0], [0.3, 0.8, -0.4]] {
            let a = shell_k(&x, 70e9, 0.3, t, 0.02); let l = plain(70e9, 0.3, t, 0.0, dir); let mut k = vec![0.0; 576]; let (ok, _, area) = lam_k(&x, &l, 0.02, &mut k);
            assert!(ok && (area - a.area).abs() < 1e-12);
            let top = a.k.iter().fold(0f64, |m, v| m.max(v.abs())); let d = a.k.iter().zip(k.iter()).fold(0f64, |m, (p, q)| m.max((p - q).abs()));
            assert!(d <= 1e-11 * top, "difference {:e} of {:e}", d, top);
            let u: Vec<f64> = (0..24).map(|i| ((i * 37 % 11) as f64 - 5.0) * 1e-3).collect(); let (n, m, _, _) = shell_centre(&x, &u, 70e9, 0.3, t); let c = lam_centre(&x, &u, &l);
            for i in 0..3 { assert!((c[i] - n[i]).abs() <= 1e-9 * (n[0].abs() + n[1].abs() + n[2].abs())); assert!((c[3 + i] - m[i]).abs() <= 1e-9 * (m[0].abs() + m[1].abs() + m[2].abs())); }
        } } }
    }
    #[test]
    fn a_body_moved_as_a_whole_feels_nothing() {
        for x in quads() {
            let l = Lam { a: [4e9, 1e9, 2e9, 0.8e9], b: [-1e8, -2e7, -5e7, -2e7], d: [5e6, 1e6, 2e6, 1e6], s: [1e8, 5e7], mt: 1.0, mr: 0.0, dir: [0.2, 0.9, 0.3] };
            let mut k = vec![0.0; 576]; assert!(lam_k(&x, &l, 0.02, &mut k).0); let top = k.iter().fold(0f64, |m, v| m.max(v.abs()));
            for m in 0..6 {
                let mut u = [0.0; 24];
                for a in 0..4 { let p = [x[3 * a], x[3 * a + 1], x[3 * a + 2]]; if m < 3 { u[6 * a + m] = 1.0; } else { let mut w = [0.0; 3]; w[m - 3] = 1.0; u[6 * a] = w[1] * p[2] - w[2] * p[1]; u[6 * a + 1] = w[2] * p[0] - w[0] * p[2]; u[6 * a + 2] = w[0] * p[1] - w[1] * p[0]; u[6 * a + 3 + m - 3] = 1.0; } }
                for i in 0..24 { let mut s = 0.0; for j in 0..24 { s += k[i * 24 + j] * u[j]; } assert!(s.abs() < 1e-9 * top, "mode {} row {}: {:e} of {:e}", m, i, s, top); }
            }
        }
    }
    #[test]
    fn a_turned_layup_turns_its_stiffness() {
        // pulled along the strong axis, whatever way the element lies: N1 = A11 e
        let x = quads()[1].clone(); let f = frame4(&x); let dir = [f.r[0] * 0.8 + f.r[3] * 0.6, f.r[1] * 0.8 + f.r[4] * 0.6, f.r[2] * 0.8 + f.r[5] * 0.6];
        let l = Lam { a: [9e9, 1e9, 2e9, 0.7e9], b: [0.0; 4], d: [9e5, 1e5, 2e5, 0.7e5], s: [1e8, 1e8], mt: 1.0, mr: 0.0, dir }; let e = 1e-4; let mut u = [0.0; 24];
        for a in 0..4 { let s = (0..3).map(|c| x[3 * a + c] * dir[c]).sum::<f64>() * e; for c in 0..3 { u[6 * a + c] = s * dir[c]; } }
        let q = lam_centre(&x, &u, &l); let (c, s) = l.angle(&f.r); let n1 = c * c * q[0] + s * s * q[1] + 2.0 * c * s * q[2]; let n2 = s * s * q[0] + c * c * q[1] - 2.0 * c * s * q[2]; let n12 = -c * s * q[0] + c * s * q[1] + (c * c - s * s) * q[2];
        assert!((n1 - 9e9 * e).abs() < 1e-3 && (n2 - 1e9 * e).abs() < 1e-3 && n12.abs() < 1e-3, "{} {} {}", n1, n2, n12);
    }
    #[test]
    fn a_free_layup_swells_without_forces() {
        // the forces of an even swelling are K times the movements of that swelling, so nothing is left over
        for x in quads()[..2].iter() {
            let l = Lam { a: [4e9, 1e9, 2e9, 0.8e9], b: [-1e8, -2e7, -5e7, -2e7], d: [5e6, 1e6, 2e6, 1e6], s: [1e8, 5e7], mt: 1.0, mr: 0.0, dir: [0.2, 0.9, 0.3] };
            let f = lam_swell(x, &l, &[1e-3; 4]); let mut k = vec![0.0; 576]; lam_k(x, &l, 0.0, &mut k); let top = f.iter().fold(0f64, |m, v| m.max(v.abs()));
            for i in 0..24 { let mut s = 0.0; for a in 0..4 { for c in 0..3 { s += k[i * 24 + 6 * a + c] * x[3 * a + c] * 1e-3; } } assert!((s - f[i]).abs() < 1e-9 * top, "{} {} {}", i, s, f[i]); }
        }
    }
}
