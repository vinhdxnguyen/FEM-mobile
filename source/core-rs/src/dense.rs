//! Small dense symmetric helpers: Cholesky, triangular solves, cyclic Jacobi eigenvalues.

use crate::meter::{chol_ops, ops};

/// Cholesky in place on the lower triangle of a row-major n x n matrix.
/// Returns -1, or the column whose pivot is not safely positive (s > tol*|d0| and d0 > 0).
pub fn chol_tol(a: &mut [f64], n: usize, tol: f64) -> i64 {
    ops(chol_ops(n, n));
    for j in 0..n {
        let d0 = a[j * n + j];
        let mut s = d0;
        for k in 0..j { s -= a[j * n + k] * a[j * n + k]; }
        if !(s > tol * d0.abs()) || !(d0 > 0.0) { return j as i64; }
        let l = s.sqrt();
        a[j * n + j] = l;
        for i in j + 1..n {
            let (ri, rj) = (i * n, j * n);
            let mut t = a[ri + j];
            for k in 0..j { t -= a[ri + k] * a[rj + k]; }
            a[ri + j] = t / l;
        }
    }
    -1
}

/// Cholesky that only asks the pivot to be positive. False if it is not.
pub fn chol(a: &mut [f64], n: usize) -> bool {
    ops(chol_ops(n, n));
    for j in 0..n {
        let mut s = a[j * n + j];
        for k in 0..j { s -= a[j * n + k] * a[j * n + k]; }
        if !(s > 0.0) { return false; }
        let l = s.sqrt();
        a[j * n + j] = l;
        for i in j + 1..n {
            let mut t = a[i * n + j];
            for k in 0..j { t -= a[i * n + k] * a[j * n + k]; }
            a[i * n + j] = t / l;
        }
    }
    true
}

/// Solve with the factor of `chol`, on x[o + i*st] for i in 0..n.
pub fn chol_solve(a: &[f64], n: usize, x: &mut [f64], o: usize, st: usize) {
    ops((2 * n * n) as f64);
    for i in 0..n {
        let mut s = x[o + i * st];
        for k in 0..i { s -= a[i * n + k] * x[o + k * st]; }
        x[o + i * st] = s / a[i * n + i];
    }
    for i in (0..n).rev() {
        let mut s = x[o + i * st];
        for k in i + 1..n { s -= a[k * n + i] * x[o + k * st]; }
        x[o + i * st] = s / a[i * n + i];
    }
}

/// Eigenvalues (diagonal of A afterwards) and vectors (columns of V) of a symmetric matrix by cyclic Jacobi.
pub fn jacobi(a: &mut [f64], n: usize, tol: f64, sweeps: usize) -> (Vec<f64>, Vec<f64>) {
    let mut v = vec![0.0; n * n]; let mut turns = 0usize;
    for i in 0..n { v[i * n + i] = 1.0; }
    for _ in 0..sweeps {
        let (mut off, mut dg) = (0.0, 0.0);
        for i in 0..n {
            dg += a[i * n + i] * a[i * n + i];
            for j in i + 1..n { off += a[i * n + j] * a[i * n + j]; }
        }
        if !(off > tol * dg) { break; }
        for i in 0..n.saturating_sub(1) {
            for j in i + 1..n {
                let apq = a[i * n + j];
                if apq == 0.0 { continue; }
                turns += 1;
                let th = (a[j * n + j] - a[i * n + i]) / (2.0 * apq);
                let t = (if th >= 0.0 { 1.0 } else { -1.0 }) / (th.abs() + (th * th + 1.0).sqrt());
                let c = 1.0 / (t * t + 1.0).sqrt();
                let s = t * c;
                for k in 0..n { let (akp, akq) = (a[k * n + i], a[k * n + j]); a[k * n + i] = c * akp - s * akq; a[k * n + j] = s * akp + c * akq; }
                for k in 0..n { let (apk, aqk) = (a[i * n + k], a[j * n + k]); a[i * n + k] = c * apk - s * aqk; a[j * n + k] = s * apk + c * aqk; }
                for k in 0..n { let (vkp, vkq) = (v[k * n + i], v[k * n + j]); v[k * n + i] = c * vkp - s * vkq; v[k * n + j] = s * vkp + c * vkq; }
            }
        }
    }
    ops((turns * (18 * n + 12)) as f64);
    let w = (0..n).map(|i| a[i * n + i]).collect();
    (w, v)
}

/// The same pseudo-random start vectors as the JavaScript: seed = (seed*1103515245 + 12345) & 0x7fffffff, value seed/0x7fffffff - 0.5.
pub struct Lcg(pub i64);
impl Lcg {
    pub fn new(seed: i64) -> Lcg { Lcg(seed) }
    pub fn next(&mut self) -> f64 {
        // JavaScript does this in doubles then & with a 32-bit int: the product is exact below 2^53 only while seed < 2^22.
        // Reproduce the double rounding, then ToInt32 and the mask.
        let p = (self.0 as f64) * 1103515245.0 + 12345.0;
        let m = js_to_int32(p) & 0x7fffffff;
        self.0 = m as i64;
        (m as f64) / 2147483647.0 - 0.5
    }
}

/// ECMAScript ToInt32 of a double.
pub fn js_to_int32(x: f64) -> i32 {
    if !x.is_finite() { return 0; }
    let t = x.trunc();
    let m = t.rem_euclid(4294967296.0);
    let u = m as u64 as u32;
    u as i32
}
