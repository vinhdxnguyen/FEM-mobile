//! Sparse direct solver: block Cholesky L L' over nodes in a fill-reducing order (minimum degree or nested dissection),
//! left-looking, b x b dense blocks. Only the factor is stored, so memory follows the fill, not the profile.
//! The off-diagonal blocks can be kept in single precision (SparseChol<f32>): half the memory, then used to precondition
//! conjugate gradients, which bring the answer back to full precision in a few steps.
use crate::bcsr::{BlockCsr, Precond};

/// How a factor entry is stored.
pub trait Store: Copy + Default { fn get(self) -> f64; fn put(v: f64) -> Self; const SIZE: usize; }
impl Store for f64 { #[inline(always)] fn get(self) -> f64 { self } #[inline(always)] fn put(v: f64) -> f64 { v } const SIZE: usize = 8; }
impl Store for f32 { #[inline(always)] fn get(self) -> f64 { self as f64 } #[inline(always)] fn put(v: f64) -> f32 { v as f32 } const SIZE: usize = 4; }

pub struct SparseChol<T: Store = f64> {
    pub b: usize, pub nn: usize,
    pub perm: Vec<u32>,       // perm[k] = node eliminated k-th
    pub cptr: Vec<usize>,     // column k: rows rows[cptr[k]..cptr[k+1]] (new numbering, all > k)
    pub rows: Vec<u32>,
    pub diag: Vec<f64>,       // b x b lower factor of each diagonal block
    pub off: Vec<T>,          // b x b block for each entry of rows
    pub flops: f64,
}

impl<T: Store> SparseChol<T> {
    /// Structure of the factor. Cheap; tells the memory and the work before any number is computed.
    pub fn symbolic(a: &BlockCsr, perm: Vec<u32>) -> SparseChol<T> {
        let nn = a.nn; let b = a.b;
        let mut inv = vec![0u32; nn]; for (k, &v) in perm.iter().enumerate() { inv[v as usize] = k as u32; }
        let mut kids: Vec<Vec<u32>> = vec![Vec::new(); nn];
        let mut cptr = vec![0usize; nn + 1]; let mut rows: Vec<u32> = Vec::new();
        let mut mark = vec![u32::MAX; nn]; let mut tmp: Vec<u32> = Vec::new(); let mut flops = 0.0;
        for j in 0..nn {
            tmp.clear(); mark[j] = j as u32;
            let v = perm[j] as usize;
            for p in a.ptr[v]..a.ptr[v + 1] { let i = inv[a.col[p] as usize]; if (i as usize) > j && mark[i as usize] != j as u32 { mark[i as usize] = j as u32; tmp.push(i); } }
            let ch = std::mem::take(&mut kids[j]);
            for &c in ch.iter() { let c = c as usize; for &i in &rows[cptr[c]..cptr[c + 1]] { if (i as usize) > j && mark[i as usize] != j as u32 { mark[i as usize] = j as u32; tmp.push(i); } } }
            tmp.sort_unstable();
            if let Some(&p) = tmp.first() { kids[p as usize].push(j as u32); }
            rows.extend_from_slice(&tmp); cptr[j + 1] = rows.len();
            let c = tmp.len() as f64 + 1.0; flops += c * c * (b * b * b) as f64;
        }
        SparseChol { b, nn, perm, cptr, rows, diag: Vec::new(), off: Vec::new(), flops }
    }
    pub fn bytes(&self) -> f64 { (self.rows.len() * self.b * self.b * T::SIZE + self.nn * self.b * self.b * 8 + self.rows.len() * 4 + self.cptr.len() * 8 + self.perm.len() * 4) as f64 }
    /// The same structure, to be factored with another storage.
    pub fn restore<U: Store>(self) -> SparseChol<U> {
        SparseChol { b: self.b, nn: self.nn, perm: self.perm, cptr: self.cptr, rows: self.rows, diag: Vec::new(), off: Vec::new(), flops: self.flops }
    }

    /// Numbers. Err(node): a pivot at that node (original numbering) is not safely positive.
    pub fn factor(&mut self, a: &BlockCsr, progress: &mut dyn FnMut(usize) -> bool) -> Result<(), i64> {
        let (nn, b) = (self.nn, self.b); let bb = b * b;
        let mut inv = vec![0u32; nn]; for (k, &v) in self.perm.iter().enumerate() { inv[v as usize] = k as u32; }
        self.diag = vec![0.0; nn * bb]; self.off = vec![T::default(); self.rows.len() * bb];
        let mut map = vec![u32::MAX; nn];
        let mut head = vec![u32::MAX; nn]; let mut next = vec![u32::MAX; nn]; let mut pos = vec![0usize; nn];
        let mut w: Vec<f64> = Vec::new(); let mut d0 = [0.0f64; 6];
        for j in 0..nn {
            let (r0, r1) = (self.cptr[j], self.cptr[j + 1]); let cnt = r1 - r0;
            w.clear(); w.resize((cnt + 1) * bb, 0.0);
            for (t, &r) in self.rows[r0..r1].iter().enumerate() { map[r as usize] = (t + 1) as u32; }
            map[j] = 0;
            let v = self.perm[j] as usize;
            for p in a.ptr[v]..a.ptr[v + 1] {
                let i = inv[a.col[p] as usize] as usize; if i < j { continue; }
                let slot = map[i] as usize; let blk = &a.val[p * bb..p * bb + bb];
                for r in 0..b { for c in 0..b { w[slot * bb + r * b + c] += blk[c * b + r]; } }
            }
            for r in 0..b { d0[r] = w[r * b + r]; }
            // updates from earlier columns k whose next row is j
            let mut k = head[j];
            while k != u32::MAX {
                let kk = k as usize; let nxt = next[kk];
                let (k0, k1) = (self.cptr[kk], self.cptr[kk + 1]); let pj = pos[kk];
                let ljk = (k0 + pj) * bb; // block L(j,k)
                let mut m = [0.0f64; 36]; for t in 0..bb { m[t] = self.off[ljk + t].get(); }
                for q in pj..(k1 - k0) {
                    let r = self.rows[k0 + q] as usize; let slot = map[r] as usize; let lrk = (k0 + q) * bb;
                    let l = &self.off[lrk..lrk + bb]; let ws = &mut w[slot * bb..slot * bb + bb];
                    match b { 6 => upd::<6, T>(ws, l, &m), 3 => upd::<3, T>(ws, l, &m), _ => upd_any(b, ws, l, &m) }
                }
                if pj + 1 < k1 - k0 { pos[kk] = pj + 1; let r = self.rows[k0 + pj + 1] as usize; next[kk] = head[r]; head[r] = k; }
                k = nxt;
            }
            head[j] = u32::MAX;
            // diagonal block: dense Cholesky with the same test as the profile solver
            for c in 0..b {
                let mut s = w[c * b + c];
                for z in 0..c { s -= w[c * b + z] * w[c * b + z]; }
                if !(s > 1e-12 * d0[c].abs()) || !(d0[c] > 0.0) { return Err(v as i64); }
                let l = s.sqrt(); w[c * b + c] = l;
                for r in c + 1..b { let mut t = w[r * b + c]; for z in 0..c { t -= w[r * b + z] * w[c * b + z]; } w[r * b + c] = t / l; }
                for r in 0..c { w[r * b + c] = 0.0; }
            }
            self.diag[j * bb..j * bb + bb].copy_from_slice(&w[..bb]);
            // off-diagonal blocks: L(r,j) = W(r) L(j,j)^-T
            for t in 0..cnt {
                let src = (t + 1) * bb; let dst = (r0 + t) * bb;
                for x in 0..b {
                    let mut o = [0.0f64; 6];
                    for c in 0..b { let mut s = w[src + x * b + c]; for z in 0..c { s -= o[z] * w[c * b + z]; } o[c] = s / w[c * b + c]; }
                    for c in 0..b { self.off[dst + x * b + c] = T::put(o[c]); }
                }
            }
            if cnt > 0 { pos[j] = 0; let r = self.rows[r0] as usize; next[j] = head[r]; head[r] = j as u32; }
            if j % 512 == 511 && !progress(j) { return Err(-2); }
        }
        Ok(())
    }
    /// Solve in place (x over all unknowns, original node numbering).
    pub fn solve(&self, x: &mut [f64]) {
        let (nn, b) = (self.nn, self.b); let bb = b * b;
        let mut y = vec![0.0; nn * b];
        for j in 0..nn { let v = self.perm[j] as usize; y[j * b..j * b + b].copy_from_slice(&x[v * b..v * b + b]); }
        for j in 0..nn {
            let d = &self.diag[j * bb..j * bb + bb];
            for r in 0..b { let mut s = y[j * b + r]; for z in 0..r { s -= d[r * b + z] * y[j * b + z]; } y[j * b + r] = s / d[r * b + r]; }
            for p in self.cptr[j]..self.cptr[j + 1] {
                let r = self.rows[p] as usize; let l = &self.off[p * bb..p * bb + bb];
                for x0 in 0..b { let mut s = 0.0; for z in 0..b { s += l[x0 * b + z].get() * y[j * b + z]; } y[r * b + x0] -= s; }
            }
        }
        for j in (0..nn).rev() {
            for p in self.cptr[j]..self.cptr[j + 1] {
                let r = self.rows[p] as usize; let l = &self.off[p * bb..p * bb + bb];
                for z in 0..b { let mut s = 0.0; for x0 in 0..b { s += l[x0 * b + z].get() * y[r * b + x0]; } y[j * b + z] -= s; }
            }
            let d = &self.diag[j * bb..j * bb + bb];
            for r in (0..b).rev() { let mut s = y[j * b + r]; for z in r + 1..b { s -= d[z * b + r] * y[j * b + z]; } y[j * b + r] = s / d[r * b + r]; }
        }
        for j in 0..nn { let v = self.perm[j] as usize; x[v * b..v * b + b].copy_from_slice(&y[j * b..j * b + b]); }
    }
    /// Solve for q right-hand sides at once, in place and in the factor's own order: x[(j * b + d) * q + c] is unknown d
    /// of the node eliminated j-th, right-hand side c. Nothing is copied or renumbered and the factor is read once for all of them;
    /// each right-hand side sees the operations of `solve` in the same order.
    pub fn solve_many(&self, x: &mut [f64], q: usize) {
        let (nn, b) = (self.nn, self.b); let bb = b * b; let bq = b * q;
        let mut yj = vec![0.0; bq]; let mut s = vec![0.0; q];
        for j in 0..nn {
            let d = &self.diag[j * bb..j * bb + bb];
            {
                let y = &mut x[j * bq..j * bq + bq];
                for r in 0..b {
                    for z in 0..r { let l = d[r * b + z]; let (lo, hi) = y.split_at_mut(r * q); let yz = &lo[z * q..z * q + q]; for c in 0..q { hi[c] -= l * yz[c]; } }
                    let dr = d[r * b + r]; for v in y[r * q..r * q + q].iter_mut() { *v /= dr; }
                }
                yj.copy_from_slice(y);
            }
            for p in self.cptr[j]..self.cptr[j + 1] {
                let r = self.rows[p] as usize; let l = &self.off[p * bb..p * bb + bb]; let yr = &mut x[r * bq..r * bq + bq];
                for x0 in 0..b {
                    for v in s.iter_mut() { *v = 0.0; }
                    for z in 0..b { let lv = l[x0 * b + z].get(); let yz = &yj[z * q..z * q + q]; for c in 0..q { s[c] += lv * yz[c]; } }
                    let t = &mut yr[x0 * q..x0 * q + q]; for c in 0..q { t[c] -= s[c]; }
                }
            }
        }
        for j in (0..nn).rev() {
            yj.copy_from_slice(&x[j * bq..j * bq + bq]);
            for p in self.cptr[j]..self.cptr[j + 1] {
                let r = self.rows[p] as usize; let l = &self.off[p * bb..p * bb + bb]; let yr = &x[r * bq..r * bq + bq];
                for z in 0..b {
                    for v in s.iter_mut() { *v = 0.0; }
                    for x0 in 0..b { let lv = l[x0 * b + z].get(); let yx = &yr[x0 * q..x0 * q + q]; for c in 0..q { s[c] += lv * yx[c]; } }
                    let t = &mut yj[z * q..z * q + q]; for c in 0..q { t[c] -= s[c]; }
                }
            }
            let d = &self.diag[j * bb..j * bb + bb];
            for r in (0..b).rev() {
                for z in r + 1..b { let l = d[z * b + r]; let (lo, hi) = yj.split_at_mut(z * q); let (t, yz) = (&mut lo[r * q..r * q + q], &hi[..q]); for c in 0..q { t[c] -= l * yz[c]; } }
                let dr = d[r * b + r]; for v in yj[r * q..r * q + q].iter_mut() { *v /= dr; }
            }
            x[j * bq..j * bq + bq].copy_from_slice(&yj);
        }
    }
}

/// w -= l m' for b x b blocks (b fixed at compile time, so the loops unroll).
#[inline(always)]
fn upd<const B: usize, T: Store>(w: &mut [f64], l: &[T], m: &[f64; 36]) {
    let w = &mut w[..B * B]; let l = &l[..B * B];
    for x in 0..B {
        let lx = &l[x * B..x * B + B];
        for y in 0..B {
            let my = &m[y * B..y * B + B];
            let mut s = 0.0;
            for z in 0..B { s += lx[z].get() * my[z]; }
            w[x * B + y] -= s;
        }
    }
}
fn upd_any<T: Store>(b: usize, w: &mut [f64], l: &[T], m: &[f64; 36]) {
    for x in 0..b { for y in 0..b { let mut s = 0.0; for z in 0..b { s += l[x * b + z].get() * m[y * b + z]; } w[x * b + y] -= s; } }
}

impl Precond for SparseChol<f32> {
    fn apply(&self, r: &[f64], z: &mut [f64]) { z.copy_from_slice(r); self.solve(z); }
}
