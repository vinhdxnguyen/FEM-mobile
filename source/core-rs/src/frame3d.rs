//! Dense parts of the 3D frame (floater) solver: factor and solve, and vibration modes by subspace iteration.
//! The frame models are small, so the matrices are dense and kept in natural order.

use crate::dense::{chol_tol, chol_solve, jacobi, Lcg};
use crate::meter::{ops, span};

/// Pivot tolerance of the frame solver.
pub const TOL: f64 = 1e-12;

fn js_max(a: f64, b: f64) -> f64 { if a.is_nan() || b.is_nan() { f64::NAN } else { a.max(b) } }

/// Factor A (n x n, row-major) and solve A x = b in place. Returns -1 or the bad pivot.
pub fn solve(a: &mut [f64], n: usize, x: &mut [f64]) -> i64 {
    let _busy = span();
    let bad = chol_tol(a, n, TOL);
    if bad >= 0 { return bad; }
    chol_solve(a, n, x, 0, 1);
    -1
}

/// Result of the subspace iteration: eigenvalues of K + sig M (ascending), the vectors (n x q, row-major) and the rounds used.
pub struct Modes { pub mu: Vec<f64>, pub x: Vec<f64>, pub iterations: usize }

/// Lowest `want` modes of (A, M) where A = K + sig M. A is factored in place. Err(()) when a factor fails.
pub fn modes(a: &mut [f64], m: &[f64], n: usize, want: usize, q: usize, sig: f64, max_it: usize) -> Result<Modes, ()> {
    let _busy = span();
    if chol_tol(a, n, TOL) >= 0 { return Err(()); }
    // one round: two products with the mass, the two small matrices, the small problem and the turned shapes (the solves count themselves)
    let round = (4 * q * m.iter().filter(|&&v| v != 0.0).count() + 6 * n * q * q + 3 * q * q * q) as f64;
    let mut x = vec![0.0; n * q]; let mut y = vec![0.0; n * q]; let mut zm = vec![0.0; n * q]; let mut my = vec![0.0; n * q];
    let mut col = vec![0.0; n];
    let mut lcg = Lcg::new(12345);
    for v in x.iter_mut() { *v = lcg.next(); }
    for i in 0..n { x[i * q] = 1.0; }
    let mul = |xx: &[f64], out: &mut [f64]| {
        for v in out.iter_mut() { *v = 0.0; }
        for r in 0..n {
            let row = &m[r * n..r * n + n];
            let o = &mut out[r * q..r * q + q];
            for (b, &mv) in row.iter().enumerate() {
                if mv == 0.0 { continue; }
                let xb = &xx[b * q..b * q + q];
                for c in 0..q { o[c] += mv * xb[c]; }
            }
        }
    };
    let mut mu: Vec<f64> = Vec::new(); let mut last: Option<Vec<f64>> = None;
    let mut it = 0;
    while it < max_it {
        ops(round);
        mul(&x, &mut zm);
        for j in 0..q {
            for i in 0..n { col[i] = zm[i * q + j]; }
            chol_solve(a, n, &mut col, 0, 1);
            for i in 0..n { y[i * q + j] = col[i]; }
        }
        mul(&y, &mut my);
        let mut kr = vec![0.0; q * q]; let mut mr = vec![0.0; q * q];
        for i in 0..q { for j in 0..q {
            let (mut s1, mut s2) = (0.0, 0.0);
            for k in 0..n { s1 += y[k * q + i] * zm[k * q + j]; s2 += y[k * q + i] * my[k * q + j]; }
            kr[i * q + j] = s1; mr[i * q + j] = s2;
        } }
        for i in 0..q { for j in i + 1..q {
            let v = (kr[i * q + j] + kr[j * q + i]) / 2.0; kr[i * q + j] = v; kr[j * q + i] = v;
            let w = (mr[i * q + j] + mr[j * q + i]) / 2.0; mr[i * q + j] = w; mr[j * q + i] = w;
        } }
        if chol_tol(&mut mr, q, TOL) >= 0 { return Err(()); }
        let mut c = vec![0.0; q * q];
        for j in 0..q { for i in 0..q { let mut s = kr[i * q + j]; for k in 0..i { s -= mr[i * q + k] * c[k * q + j]; } c[i * q + j] = s / mr[i * q + i]; } }
        for i in 0..q { for j in 0..q { let mut s = c[i * q + j]; for k in 0..j { s -= mr[j * q + k] * c[i * q + k]; } c[i * q + j] = s / mr[j * q + j]; } }
        for i in 0..q { for j in i + 1..q { let v = (c[i * q + j] + c[j * q + i]) / 2.0; c[i * q + j] = v; c[j * q + i] = v; } }
        let (w, v) = jacobi(&mut c, q, 1e-26, 60);
        let mut ord: Vec<usize> = (0..q).collect();
        ord.sort_by(|&p, &r| w[p].partial_cmp(&w[r]).unwrap_or(std::cmp::Ordering::Equal));
        let mut qm = vec![0.0; q * q];
        for j in 0..q { let src = ord[j]; for i in (0..q).rev() { let mut s = v[i * q + src]; for k in i + 1..q { s -= mr[k * q + i] * qm[k * q + j]; } qm[i * q + j] = s / mr[i * q + i]; } }
        for i in 0..n { for j in 0..q { let mut s = 0.0; for k in 0..q { s += y[i * q + k] * qm[k * q + j]; } x[i * q + j] = s; } }
        mu = ord.iter().map(|&o| w[o]).collect();
        if let Some(l) = &last {
            let mut worst = 0.0;
            for j in 0..want { worst = js_max(worst, (mu[j] - l[j]).abs() / js_max(mu[j].abs(), sig)); }
            if worst < 1e-10 { break; }
        }
        last = Some(mu.clone());
        it += 1;
    }
    Ok(Modes { mu, x, iterations: it + 1 })
}
