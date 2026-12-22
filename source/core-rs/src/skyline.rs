//! Profile (skyline) storage and L D L' factorisation: row i holds columns first[i] .. i.
use crate::meter::{ops, span};
use crate::order::Graph;

/// Equation numbers for the unknowns that are not held, following a node order, and the matrix profile.
pub struct Numbering { pub eq: Vec<i32>, pub n: usize, pub first: Vec<usize>, pub ptr: Vec<usize>, pub work: f64 }
impl Numbering {
    pub fn size(&self) -> usize { self.ptr[self.n] }
    pub fn new(nn: usize, nd: usize, nen: usize, conn: &[u32], fix: &[u8], order: Option<&[u32]>) -> Numbering {
        let mut eq = vec![-1i32; nn * nd]; let mut n = 0usize;
        for i in 0..nn { let node = match order { Some(o) => o[i] as usize, None => i }; for d in 0..nd { if fix[node * nd + d] == 0 { eq[node * nd + d] = n as i32; n += 1; } } }
        let mut first: Vec<usize> = (0..n).collect();
        let ne = conn.len() / nen;
        for e in 0..ne {
            let mut lo = n;
            for k in 0..nen { for d in 0..nd { let q = eq[conn[e * nen + k] as usize * nd + d]; if q >= 0 && (q as usize) < lo { lo = q as usize; } } }
            for k in 0..nen { for d in 0..nd { let q = eq[conn[e * nen + k] as usize * nd + d]; if q >= 0 && lo < first[q as usize] { first[q as usize] = lo; } } }
        }
        let mut ptr = vec![0usize; n + 1]; let mut work = 0.0;
        for i in 0..n { let h = i - first[i]; ptr[i + 1] = ptr[i] + h + 1; work += (h * h) as f64 / 2.0; }
        Numbering { eq, n, first, ptr, work }
    }
    /// The cheaper of the model's own node order and reverse Cuthill-McKee.
    pub fn best(nn: usize, nd: usize, nen: usize, conn: &[u32], fix: &[u8], g: &Graph) -> Numbering {
        let a = Numbering::new(nn, nd, nen, conn, fix, None);
        let o = crate::order::rcm(nn, g);
        let b = Numbering::new(nn, nd, nen, conn, fix, Some(&o));
        if b.work < a.work { b } else { a }
    }
}

pub struct Skyline { pub val: Vec<f64> }
impl Skyline {
    /// L D L' in place. Err(i): the pivot of equation i is not safely positive.
    /// The sums over a row are taken four columns at a time: each sum still adds its terms in the same order,
    /// so the numbers are the same to the last bit, but the four run side by side instead of one waiting on the other.
    pub fn factor(val: &mut [f64], num: &Numbering) -> Result<(), usize> {
        let _busy = span(); let mut pairs = 0usize;   // products taken off so far
        let (n, first, ptr) = (num.n, &num.first, &num.ptr);
        for i in 0..n {
            let fi = first[i]; let (prev, cur) = val.split_at_mut(ptr[i]);
            let row = &mut cur[..i - fi + 1]; let d0 = row[i - fi];
            let mut j = fi;
            while j < i {
                if j + 4 <= i {
                    let f = [first[j], first[j + 1], first[j + 2], first[j + 3]];
                    let k = [fi.max(f[0]), fi.max(f[1]), fi.max(f[2]), fi.max(f[3])];
                    let ks = k[0].max(k[1]).max(k[2]).max(k[3]);
                    if ks <= j {
                        let p = [ptr[j] - f[0], ptr[j + 1] - f[1], ptr[j + 2] - f[2], ptr[j + 3] - f[3]];
                        let mut s = [row[j - fi], row[j + 1 - fi], row[j + 2 - fi], row[j + 3 - fi]];
                        for c in 0..4 { if k[c] < ks { let (a, b) = (&row[k[c] - fi..ks - fi], &prev[p[c] + k[c]..p[c] + ks]); for t in 0..a.len() { s[c] -= a[t] * b[t]; } } }
                        let len = j - ks; let a = &row[ks - fi..j - fi];
                        let (b0, b1, b2, b3) = (&prev[p[0] + ks..p[0] + j], &prev[p[1] + ks..p[1] + j], &prev[p[2] + ks..p[2] + j], &prev[p[3] + ks..p[3] + j]);
                        let (mut s0, mut s1, mut s2, mut s3) = (s[0], s[1], s[2], s[3]);
                        for t in 0..len { let at = a[t]; s0 -= at * b0[t]; s1 -= at * b1[t]; s2 -= at * b2[t]; s3 -= at * b3[t]; }
                        s1 -= s0 * prev[p[1] + j];
                        s2 -= s0 * prev[p[2] + j]; s2 -= s1 * prev[p[2] + j + 1];
                        s3 -= s0 * prev[p[3] + j]; s3 -= s1 * prev[p[3] + j + 1]; s3 -= s2 * prev[p[3] + j + 2];
                        row[j - fi] = s0; row[j + 1 - fi] = s1; row[j + 2 - fi] = s2; row[j + 3 - fi] = s3;
                        pairs += 4 * j + 6 - (k[0] + k[1] + k[2] + k[3]); j += 4; continue;
                    }
                }
                let fj = first[j]; let pj = ptr[j] - fj; let mut s = row[j - fi];
                let k0 = if fi > fj { fi } else { fj };
                let (a, b) = (&row[k0 - fi..j - fi], &prev[pj + k0..pj + j]);
                for t in 0..a.len() { s -= a[t] * b[t]; }
                row[j - fi] = s; pairs += j - k0; j += 1;
            }
            let mut d = d0;
            for j in fi..i { let g = row[j - fi]; let l = g / prev[ptr[j + 1] - 1]; row[j - fi] = l; d -= g * l; }
            if !(d > 1e-12 * d0.abs()) || !(d0 > 0.0) { return Err(i); }
            row[i - fi] = d;
        }
        ops((2 * pairs + 3 * (ptr[n] - n)) as f64);
        Ok(())
    }
    pub fn backsolve(val: &[f64], num: &Numbering, x: &mut [f64]) {
        let _busy = span(); let mut pairs = num.size() - num.n;
        let (n, first, ptr) = (num.n, &num.first, &num.ptr);
        for i in 0..n { let fi = first[i]; let pi = ptr[i] - fi; let mut s = x[i]; for k in fi..i { s -= val[pi + k] * x[k]; } x[i] = s; }
        for i in 0..n { x[i] /= val[ptr[i + 1] - 1]; }
        for i in (0..n).rev() { let f2 = first[i]; let p2 = ptr[i] - f2; let xi = x[i]; if xi != 0.0 { for k in f2..i { x[k] -= val[p2 + k] * xi; } pairs += i - f2; } }
        ops((2 * pairs + n) as f64);
    }
    /// The same for q right-hand sides at once, kept row by row: x[i * q + c] is unknown i of right-hand side c.
    /// Each right-hand side sees the operations of `backsolve` in the same order; the factor is read once for all of them.
    pub fn backsolve_many(val: &[f64], num: &Numbering, x: &mut [f64], q: usize) {
        let _busy = span(); let mut pairs = num.size() - num.n;
        let (n, first, ptr) = (num.n, &num.first, &num.ptr);
        for i in 0..n {
            let fi = first[i]; let pi = ptr[i] - fi;
            let (head, tail) = x.split_at_mut(i * q); let xi = &mut tail[..q];
            for k in fi..i { let l = val[pi + k]; let xk = &head[k * q..k * q + q]; for c in 0..q { xi[c] -= l * xk[c]; } }
        }
        for i in 0..n { let d = val[ptr[i + 1] - 1]; for v in x[i * q..i * q + q].iter_mut() { *v /= d; } }
        let mut xi = vec![0.0; q];
        for i in (0..n).rev() {
            let f2 = first[i]; let p2 = ptr[i] - f2; xi.copy_from_slice(&x[i * q..i * q + q]);
            if xi.iter().all(|v| *v == 0.0) { continue; }
            for k in f2..i { let l = val[p2 + k]; let xk = &mut x[k * q..k * q + q]; for c in 0..q { xk[c] -= l * xi[c]; } }
            pairs += i - f2;
        }
        ops(((2 * pairs + n) * q) as f64);
    }
}
