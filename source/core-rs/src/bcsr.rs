//! Block sparse storage over nodes (b x b blocks, b = unknowns per node), held unknowns replaced by identity rows.
//! Used by the iterative solver (conjugate gradients) and the sparse direct solver.
use crate::order::Graph;

pub struct BlockCsr { pub nn: usize, pub b: usize, pub ptr: Vec<usize>, pub col: Vec<u32>, pub val: Vec<f64> }

impl BlockCsr {
    /// Structure from the node graph, columns sorted in each row.
    pub fn from_graph(g: &Graph, nn: usize, b: usize) -> BlockCsr {
        // the node graph leaves a node out of its own list: put the diagonal block in
        let mut ptr = vec![0usize; nn + 1]; let mut col: Vec<u32> = Vec::with_capacity(g.list.len() + nn);
        for i in 0..nn {
            let s = col.len();
            col.push(i as u32); col.extend_from_slice(&g.list[g.ptr[i]..g.ptr[i + 1]]);
            col[s..].sort_unstable();
            ptr[i + 1] = col.len();
        }
        let nnz = col.len();
        BlockCsr { nn, b, ptr, col, val: vec![0.0; nnz * b * b] }
    }
    #[inline] pub fn find(&self, i: usize, j: u32) -> usize {
        let s = &self.col[self.ptr[i]..self.ptr[i + 1]];
        self.ptr[i] + s.binary_search(&j).unwrap()
    }
    /// Add an element matrix (ned x ned, row major) for the nodes `nodes`.
    pub fn add(&mut self, nodes: &[u32], k: &[f64]) {
        let b = self.b; let nen = nodes.len(); let ned = nen * b; let bb = b * b;
        for a in 0..nen {
            let ra = nodes[a] as usize;
            for c in 0..nen {
                let p = self.find(ra, nodes[c]) * bb;
                for i in 0..b { let row = (a * b + i) * ned + c * b; for j in 0..b { self.val[p + i * b + j] += k[row + j]; } }
            }
        }
    }
    /// Hold the marked unknowns at zero: their rows and columns become those of the identity.
    pub fn hold(&mut self, fix: &[u8]) {
        let b = self.b; let bb = b * b;
        for i in 0..self.nn {
            for p in self.ptr[i]..self.ptr[i + 1] {
                let j = self.col[p] as usize;
                for r in 0..b { for c in 0..b {
                    if fix[i * b + r] != 0 || fix[j * b + c] != 0 { self.val[p * bb + r * b + c] = if i == j && r == c { 1.0 } else { 0.0 }; }
                } }
            }
        }
    }
    pub fn mul(&self, x: &[f64], y: &mut [f64]) {
        match self.b { 3 => self.mul_b::<3>(x, y), 6 => self.mul_b::<6>(x, y), _ => unreachable!() }
    }
    /// The same sums in the same order whatever the block size; knowing the size lets the compiler unroll the inner loops.
    fn mul_b<const B: usize>(&self, x: &[f64], y: &mut [f64]) {
        let bb = B * B;
        for i in 0..self.nn {
            let mut acc = [0.0f64; B];
            for p in self.ptr[i]..self.ptr[i + 1] {
                let j = self.col[p] as usize; let blk = &self.val[p * bb..p * bb + bb]; let xj = &x[j * B..j * B + B];
                for r in 0..B { let mut s = 0.0; for c in 0..B { s += blk[r * B + c] * xj[c]; } acc[r] += s; }
            }
            y[i * B..i * B + B].copy_from_slice(&acc);
        }
    }
    pub fn bytes(&self) -> f64 { (self.val.len() * 8 + self.col.len() * 4 + self.ptr.len() * 8) as f64 }
}

/// Inverse of each diagonal block (block Jacobi), kept in single precision to halve its memory.
pub struct BlockJacobi { b: usize, inv: Vec<f32> }
impl BlockJacobi {
    pub fn new(a: &BlockCsr) -> Option<BlockJacobi> {
        let b = a.b; let bb = b * b; let mut inv = vec![0f32; a.nn * bb]; let mut m = vec![0.0f64; bb];
        for i in 0..a.nn {
            let p = a.find(i, i as u32);
            m.copy_from_slice(&a.val[p * bb..p * bb + bb]);
            if !crate::dense::chol(&mut m, b) { return None; }
            let mut e = vec![0.0; bb];
            for c in 0..b { for r in 0..b { e[r * b + c] = if r == c { 1.0 } else { 0.0 }; } crate::dense::chol_solve(&m, b, &mut e, c, b); }
            for t in 0..bb { inv[i * bb + t] = e[t] as f32; }
        }
        Some(BlockJacobi { b, inv })
    }
}
/// What conjugate gradients solve with: y = A x.
pub trait Operator { fn mul(&self, x: &[f64], y: &mut [f64]); }
impl Operator for BlockCsr { fn mul(&self, x: &[f64], y: &mut [f64]) { BlockCsr::mul(self, x, y) } }
/// What preconditions conjugate gradients: z = P^-1 r.
pub trait Precond { fn apply(&self, r: &[f64], z: &mut [f64]); }
impl Precond for BlockJacobi {
    fn apply(&self, r: &[f64], z: &mut [f64]) {
        let b = self.b; let bb = b * b; let nn = r.len() / b;
        for i in 0..nn { let m = &self.inv[i * bb..i * bb + bb]; for p in 0..b { let mut s = 0.0; for q in 0..b { s += m[p * b + q] as f64 * r[i * b + q]; } z[i * b + p] = s; } }
    }
}
impl BlockJacobi {
    pub fn bytes(&self) -> f64 { (self.inv.len() * 4) as f64 }
}

pub struct CgOut { pub iterations: usize, pub rel: f64, pub ok: bool, pub cancelled: bool }
/// Preconditioned conjugate gradients on A x = f, starting from zero. Stops at |r| <= rtol |f|.
pub fn pcg(a: &dyn Operator, pre: &dyn Precond, f: &[f64], x: &mut [f64], rtol: f64, maxit: usize, progress: &mut dyn FnMut(usize, f64) -> bool) -> CgOut {
    let n = f.len();
    let mut r = f.to_vec(); let mut z = vec![0.0; n]; let mut p = vec![0.0; n]; let mut q = vec![0.0; n];
    for v in x.iter_mut() { *v = 0.0; }
    let fn2 = f.iter().map(|v| v * v).sum::<f64>().sqrt();
    if fn2 == 0.0 { return CgOut { iterations: 0, rel: 0.0, ok: true, cancelled: false }; }
    pre.apply(&r, &mut z); p.copy_from_slice(&z);
    let mut rz: f64 = r.iter().zip(z.iter()).map(|(a, b)| a * b).sum();
    let mut it = 0; let mut rel = 1.0;
    while it < maxit {
        a.mul(&p, &mut q);
        let pq: f64 = p.iter().zip(q.iter()).map(|(a, b)| a * b).sum();
        if !(pq > 0.0) { return CgOut { iterations: it, rel, ok: false, cancelled: false }; }
        let al = rz / pq;
        for i in 0..n { x[i] += al * p[i]; r[i] -= al * q[i]; }
        it += 1;
        rel = r.iter().map(|v| v * v).sum::<f64>().sqrt() / fn2;
        if it % 25 == 0 && !progress(it, rel) { return CgOut { iterations: it, rel, ok: false, cancelled: true }; }
        if rel <= rtol { return CgOut { iterations: it, rel, ok: true, cancelled: false }; }
        pre.apply(&r, &mut z);
        let rz2: f64 = r.iter().zip(z.iter()).map(|(a, b)| a * b).sum();
        let be = rz2 / rz; rz = rz2;
        for i in 0..n { p[i] = z[i] + be * p[i]; }
    }
    CgOut { iterations: it, rel, ok: false, cancelled: false }
}
