//! Symmetric banded matrix (lower band, row-major, width bw + 1) for the 2D frame solver:
//! Cholesky in place, solves with the factor, and products with the unfactored matrix.

use crate::meter::{ops, span};

pub struct Band { pub neq: usize, pub bw: usize, pub a: Vec<f64> }

impl Band {
    pub fn new(neq: usize, bw: usize, a: Vec<f64>) -> Band { Band { neq, bw, a } }

    /// Cholesky in place. -1, or the row where the matrix stopped being safely positive (sum <= 1e-13 d0).
    pub fn chol(&mut self, d0: &[f64]) -> i64 {
        let _busy = span(); let mut pairs = 0usize;
        let (neq, bw) = (self.neq, self.bw); let w = bw + 1; let k = &mut self.a;
        for j in 0..neq {
            let k0 = j.saturating_sub(bw);
            let mut sum = k[j * w + bw];
            for kk in k0..j { let l = k[j * w + kk + bw - j]; sum -= l * l; }
            if !(sum > 1e-13 * d0[j]) { return j as i64; }
            let ljj = sum.sqrt(); k[j * w + bw] = ljj;
            let imax = (neq - 1).min(j + bw); pairs += j - k0;
            for i in j + 1..=imax {
                let mut s2 = k[i * w + j + bw - i];
                let kk0 = k0.max(i.saturating_sub(bw)); pairs += j - kk0;
                for kk in kk0..j { s2 -= k[i * w + kk + bw - i] * k[j * w + kk + bw - j]; }
                k[i * w + j + bw - i] = s2 / ljj;
            }
        }
        ops((2 * pairs + self.under() + neq) as f64);
        -1
    }
    /// Numbers under the diagonal.
    fn under(&self) -> usize { let (n, b) = (self.neq, self.bw.min(self.neq.max(1) - 1)); b * n - b * (b + 1) / 2 }

    /// Solve with the factor from `chol`, in place.
    pub fn solve(&self, x: &mut [f64]) {
        let _busy = span(); ops((4 * self.under() + 2 * self.neq) as f64);
        let (neq, bw) = (self.neq, self.bw); let w = bw + 1; let k = &self.a;
        for i in 0..neq {
            let mut s = x[i];
            for kk in i.saturating_sub(bw)..i { s -= k[i * w + kk + bw - i] * x[kk]; }
            x[i] = s / k[i * w + bw];
        }
        for i in (0..neq).rev() {
            let mut s = x[i]; let kmax = (neq - 1).min(i + bw);
            for kk in i + 1..=kmax { s -= k[kk * w + i + bw - kk] * x[kk]; }
            x[i] = s / k[i * w + bw];
        }
    }

    /// y = A x for the unfactored matrix.
    pub fn mul(&self, x: &[f64], y: &mut [f64]) {
        let _busy = span(); ops((4 * self.under() + 2 * self.neq) as f64);
        let (neq, bw) = (self.neq, self.bw); let w = bw + 1; let a = &self.a;
        for v in y.iter_mut() { *v = 0.0; }
        for i in 0..neq {
            let xi = x[i]; let mut s = a[i * w + bw] * xi; let row = i * w + bw - i;
            for kk in i.saturating_sub(bw)..i { let av = a[row + kk]; s += av * x[kk]; y[kk] += av * xi; }
            y[i] += s;
        }
    }
}
