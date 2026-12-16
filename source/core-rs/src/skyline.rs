//! Profile (skyline) storage and L D L' factorisation: row i holds columns first[i] .. i.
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
    pub fn factor(val: &mut [f64], num: &Numbering) -> Result<(), usize> {
        let (n, first, ptr) = (num.n, &num.first, &num.ptr);
        for i in 0..n {
            let fi = first[i]; let pi = ptr[i] - fi; let d0 = val[pi + i];
            for j in fi..i {
                let fj = first[j]; let pj = ptr[j] - fj; let mut s = val[pi + j];
                let k0 = if fi > fj { fi } else { fj };
                let (a, b) = (&val[pi + k0..pi + j], &val[pj + k0..pj + j]);
                for t in 0..a.len() { s -= a[t] * b[t]; }
                val[pi + j] = s;
            }
            let mut d = d0;
            for j in fi..i { let g = val[pi + j]; let l = g / val[ptr[j + 1] - 1]; val[pi + j] = l; d -= g * l; }
            if !(d > 1e-12 * d0.abs()) || !(d0 > 0.0) { return Err(i); }
            val[pi + i] = d;
        }
        Ok(())
    }
    pub fn backsolve(val: &[f64], num: &Numbering, x: &mut [f64]) {
        let (n, first, ptr) = (num.n, &num.first, &num.ptr);
        for i in 0..n { let fi = first[i]; let pi = ptr[i] - fi; let mut s = x[i]; for k in fi..i { s -= val[pi + k] * x[k]; } x[i] = s; }
        for i in 0..n { x[i] /= val[ptr[i + 1] - 1]; }
        for i in (0..n).rev() { let f2 = first[i]; let p2 = ptr[i] - f2; let xi = x[i]; if xi != 0.0 { for k in f2..i { x[k] -= val[p2 + k] * xi; } } }
    }
}
