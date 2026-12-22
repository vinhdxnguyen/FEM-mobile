//! Multigrid for solid models, used to precondition conjugate gradients (smoothed aggregation).
//!
//! Conjugate gradients with block Jacobi need a number of steps that grows with the model: hundreds to thousands for a
//! solid of 100 000 unknowns. Multigrid removes the slow part of the error on smaller and smaller copies of the problem,
//! so the number of steps stays at a few tens whatever the size.
//!
//! The copies are made from the matrix alone, so any mesh will do:
//!  - neighbouring nodes are gathered into groups (aggregates);
//!  - each group may move as a rigid body (three movements, three turns), which gives six unknowns per group;
//!  - the rigid movements, smoothed once with the matrix, carry values between a level and the next (the prolongator P);
//!  - the matrix of the next level is P' A P.
//! One cycle sweeps down the levels and up again with Gauss-Seidel (forwards going down, backwards going up, so the cycle
//! is symmetric) and solves the last, small level exactly.
//!
//! Thin walls: where bricks are much thinner than they are wide, the nodes through the thickness are swept together as one
//! run and kept in one group (`thin_runs`, `Runs`). Swept one node at a time, the bending of the wall is hardly touched and
//! the steps run into the thousands.
//!
//! Memory: the matrix is kept as its upper triangle only (`SymBlocks`), which halves it, and the prolongators in single precision.
use crate::bcsr::{Operator, Precond};
use crate::dense::{chol, chol_solve, Lcg};
use crate::meter::ops;
use crate::order::Graph;
use crate::spchol::Store;
use std::cell::RefCell;

/// For the timing tools only (native builds): called with the name of each stage as the levels are built.
#[cfg(not(target_arch = "wasm32"))] pub static TRACE: std::sync::Mutex<Option<fn(&str)>> = std::sync::Mutex::new(None);
#[cfg(not(target_arch = "wasm32"))] pub(crate) fn trace(s: &str) { if let Ok(g) = TRACE.lock() { if let Some(f) = *g { f(s); } } }
#[cfg(target_arch = "wasm32")] #[inline(always)] pub(crate) fn trace(_s: &str) {}

/// Symmetric block matrix over nodes, upper triangle by rows: row i holds its own (full) diagonal block first,
/// then the blocks (i, j) for j > i with the columns in rising order. Held unknowns are identity rows.
pub struct SymBlocks<T: Store = f64> { pub nn: usize, pub b: usize, pub ptr: Vec<usize>, pub col: Vec<u32>, pub val: Vec<T> }

impl<T: Store> SymBlocks<T> {
    /// Structure from the node graph (which leaves a node out of its own list), with the nodes renumbered:
    /// `order[new] = old`, `place[old] = new`.
    pub fn from_graph(g: &Graph, nn: usize, b: usize, order: &[u32], place: &[u32]) -> SymBlocks<T> {
        let mut ptr = vec![0usize; nn + 1]; let mut col: Vec<u32> = Vec::with_capacity(g.list.len() / 2 + nn);
        for i in 0..nn {
            let s = col.len(); col.push(i as u32); let o = order[i] as usize;
            for &m in &g.list[g.ptr[o]..g.ptr[o + 1]] { let m = place[m as usize]; if m as usize > i { col.push(m); } }
            col[s + 1..].sort_unstable();
            ptr[i + 1] = col.len();
        }
        let n = col.len() * b * b;
        SymBlocks { nn, b, ptr, col, val: vec![T::default(); n] }
    }
    #[inline] pub fn find(&self, i: usize, j: u32) -> usize { self.ptr[i] + self.col[self.ptr[i]..self.ptr[i + 1]].binary_search(&j).unwrap() }
    /// Add an element matrix (ned x ned, row major) for the nodes `nodes`.
    pub fn add(&mut self, nodes: &[u32], k: &[f64]) {
        let b = self.b; let nen = nodes.len(); let ned = nen * b; let bb = b * b;
        for a in 0..nen {
            let ra = nodes[a];
            for c in 0..nen {
                if nodes[c] < ra { continue; }
                let p = self.find(ra as usize, nodes[c]) * bb;
                for i in 0..b { let row = (a * b + i) * ned + c * b; for j in 0..b { let v = &mut self.val[p + i * b + j]; *v = T::put(v.get() + k[row + j]); } }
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
                    if fix[i * b + r] != 0 || fix[j * b + c] != 0 { self.val[p * bb + r * b + c] = T::put(if i == j && r == c { 1.0 } else { 0.0 }); }
                } }
            }
        }
    }
    pub fn bytes(&self) -> f64 { (self.val.len() * T::SIZE + self.col.len() * 4 + self.ptr.len() * 8) as f64 }
    pub fn mul(&self, x: &[f64], y: &mut [f64]) { match self.b { 3 => mul_b::<3, T>(self, x, y), 6 => mul_b::<6, T>(self, x, y), _ => unreachable!() } }
    /// The inverse of every diagonal block, in single precision. None when a block is not positive definite.
    pub fn diag_inverse(&self) -> Option<Vec<f32>> {
        let b = self.b; let bb = b * b; let mut inv = vec![0f32; self.nn * bb]; let mut m = [0.0f64; 36]; let mut e = [0.0f64; 36];
        for i in 0..self.nn {
            let p = self.ptr[i] * bb;
            for t in 0..bb { m[t] = self.val[p + t].get(); }
            if !chol(&mut m[..bb], b) { return None; }
            for c in 0..b { for r in 0..b { e[r * b + c] = if r == c { 1.0 } else { 0.0 }; } chol_solve(&m[..bb], b, &mut e[..bb], c, b); }
            for r in 0..b { for c in 0..b { inv[i * bb + r * b + c] = ((e[r * b + c] + e[c * b + r]) / 2.0) as f32; } }
        }
        Some(inv)
    }
}
impl Operator for SymBlocks<f64> { fn mul(&self, x: &[f64], y: &mut [f64]) { SymBlocks::mul(self, x, y) } }

/* The loops below are written once for a block size known at compile time, so that they unroll: 3 for the model, 6 for the levels. */
fn mul_b<const B: usize, T: Store>(a: &SymBlocks<T>, x: &[f64], y: &mut [f64]) {
    let bb = B * B; y.fill(0.0); ops((2 * (a.col.len() - a.nn) * (2 * bb + B) + a.nn * (2 * bb + B)) as f64);
    for i in 0..a.nn {
        let (p0, p1) = (a.ptr[i], a.ptr[i + 1]); let mut xi = [0.0f64; B]; xi.copy_from_slice(&x[i * B..i * B + B]); let mut yi = [0.0f64; B];
        let d = &a.val[p0 * bb..p0 * bb + bb];
        for r in 0..B { let mut s = 0.0; for c in 0..B { s += d[r * B + c].get() * xi[c]; } yi[r] = s; }
        for p in p0 + 1..p1 {
            let j = a.col[p] as usize; let blk = &a.val[p * bb..p * bb + bb];
            let xj = &x[j * B..j * B + B];
            for r in 0..B { let mut s = 0.0; for c in 0..B { s += blk[r * B + c].get() * xj[c]; } yi[r] += s; }
            let yj = &mut y[j * B..j * B + B];
            for c in 0..B { let mut s = 0.0; for r in 0..B { s += blk[r * B + c].get() * xi[r]; } yj[c] += s; }
        }
        for r in 0..B { y[i * B + r] += yi[r]; }
    }
}
/// Gauss-Seidel forwards from x = 0: (D + L) x = rhs. `t` is working room.
fn fwd0<const B: usize, T: Store>(a: &SymBlocks<T>, dinv: &[f32], rhs: &[f64], x: &mut [f64], t: &mut [f64]) {
    let bb = B * B; t.fill(0.0);
    for i in 0..a.nn {
        let mut s = [0.0f64; B]; for r in 0..B { s[r] = rhs[i * B + r] - t[i * B + r]; }
        let d = &dinv[i * bb..i * bb + bb]; let mut xi = [0.0f64; B];
        for r in 0..B { let mut v = 0.0; for c in 0..B { v += d[r * B + c] as f64 * s[c]; } xi[r] = v; }
        x[i * B..i * B + B].copy_from_slice(&xi);
        for p in a.ptr[i] + 1..a.ptr[i + 1] {
            let j = a.col[p] as usize; let blk = &a.val[p * bb..p * bb + bb]; let tj = &mut t[j * B..j * B + B];
            for c in 0..B { let mut v = 0.0; for r in 0..B { v += blk[r * B + c].get() * xi[r]; } tj[c] += v; }
        }
    }
}
/// What is left of rhs after `fwd0`: rhs - A x = -U x.
fn left0<const B: usize, T: Store>(a: &SymBlocks<T>, x: &[f64], res: &mut [f64]) {
    let bb = B * B;
    for i in 0..a.nn {
        let mut s = [0.0f64; B];
        for p in a.ptr[i] + 1..a.ptr[i + 1] {
            let j = a.col[p] as usize; let blk = &a.val[p * bb..p * bb + bb]; let xj = &x[j * B..j * B + B];
            for r in 0..B { let mut v = 0.0; for c in 0..B { v += blk[r * B + c].get() * xj[c]; } s[r] -= v; }
        }
        res[i * B..i * B + B].copy_from_slice(&s);
    }
}
/// Gauss-Seidel backwards: (D + U) x_new = rhs - L x.
fn bwd<const B: usize, T: Store>(a: &SymBlocks<T>, dinv: &[f32], rhs: &[f64], x: &mut [f64], t: &mut [f64]) {
    let bb = B * B; t.fill(0.0);
    for i in 0..a.nn {
        let mut xi = [0.0f64; B]; xi.copy_from_slice(&x[i * B..i * B + B]);
        for p in a.ptr[i] + 1..a.ptr[i + 1] {
            let j = a.col[p] as usize; let blk = &a.val[p * bb..p * bb + bb]; let tj = &mut t[j * B..j * B + B];
            for c in 0..B { let mut v = 0.0; for r in 0..B { v += blk[r * B + c].get() * xi[r]; } tj[c] += v; }
        }
    }
    for i in (0..a.nn).rev() {
        let mut s = [0.0f64; B]; for r in 0..B { s[r] = rhs[i * B + r] - t[i * B + r]; }
        for p in a.ptr[i] + 1..a.ptr[i + 1] {
            let j = a.col[p] as usize; let blk = &a.val[p * bb..p * bb + bb]; let xj = &x[j * B..j * B + B];
            for r in 0..B { let mut v = 0.0; for c in 0..B { v += blk[r * B + c].get() * xj[c]; } s[r] -= v; }
        }
        let d = &dinv[i * bb..i * bb + bb];
        for r in 0..B { let mut v = 0.0; for c in 0..B { v += d[r * B + c] as f64 * s[c]; } x[i * B + r] = v; }
    }
}
/// Operations of a sweep down or up a level: every block off the diagonal is used twice, every one on it once.
fn sweep_ops<T: Store>(a: &SymBlocks<T>) -> f64 { let (b, bb) = (a.b, a.b * a.b); (2 * (a.col.len() - a.nn) * (2 * bb + b) + a.nn * (2 * bb + b)) as f64 }
fn sweep_down<T: Store>(a: &SymBlocks<T>, dinv: &[f32], rhs: &[f64], x: &mut [f64], res: &mut [f64], t: &mut [f64]) {
    ops(sweep_ops(a));
    match a.b { 6 => { fwd0::<6, T>(a, dinv, rhs, x, t); left0::<6, T>(a, x, res) }, _ => unreachable!() }
}
fn sweep_up<T: Store>(a: &SymBlocks<T>, dinv: &[f32], rhs: &[f64], x: &mut [f64], t: &mut [f64]) {
    ops(sweep_ops(a));
    match a.b { 6 => bwd::<6, T>(a, dinv, rhs, x, t), _ => unreachable!() }
}

/// Values between a level (rows: its nodes, `rb` unknowns each) and the next (columns: its groups, six unknowns each).
pub struct Prol { pub rb: usize, pub ptr: Vec<usize>, pub col: Vec<u32>, pub val: Vec<f32> }
impl Prol {
    fn bytes(&self) -> f64 { (self.val.len() * 4 + self.col.len() * 4 + self.ptr.len() * 8) as f64 }
    /// rc = P' r
    fn restrict(&self, r: &[f64], rc: &mut [f64]) {
        let rb = self.rb; let w = rb * 6; rc.fill(0.0); ops((self.col.len() * 2 * w) as f64);
        for i in 0..self.ptr.len() - 1 {
            let ri = &r[i * rb..i * rb + rb];
            for p in self.ptr[i]..self.ptr[i + 1] {
                let blk = &self.val[p * w..p * w + w]; let o = &mut rc[self.col[p] as usize * 6..self.col[p] as usize * 6 + 6];
                for a in 0..rb { let v = ri[a]; let row = &blk[a * 6..a * 6 + 6]; for c in 0..6 { o[c] += row[c] as f64 * v; } }
            }
        }
    }
    /// x += P xc
    fn prolong(&self, xc: &[f64], x: &mut [f64]) {
        let rb = self.rb; let w = rb * 6; ops((self.col.len() * (2 * w + rb)) as f64);
        for i in 0..self.ptr.len() - 1 {
            let xi = &mut x[i * rb..i * rb + rb];
            for p in self.ptr[i]..self.ptr[i + 1] {
                let blk = &self.val[p * w..p * w + w]; let c0 = &xc[self.col[p] as usize * 6..self.col[p] as usize * 6 + 6];
                for a in 0..rb { let row = &blk[a * 6..a * 6 + 6]; let mut s = 0.0; for c in 0..6 { s += row[c] as f64 * c0[c]; } xi[a] += s; }
            }
        }
    }
}

/// How many nodes at most are smoothed together (see `thin_runs`).
pub const RUN_MAX: usize = 8;

/// Where bricks are thin (a plate or a wall made of flat bricks), the nodes through the thickness sit much closer to each
/// other than to the rest, and smoothing them one at a time leaves the bending of the plate almost untouched. Such nodes
/// are found here from the coordinates and put in runs, to be smoothed together. A node belongs to a run when one or two
/// neighbours are clearly its nearest (within 1.5 times the nearest distance squared, the others at 3 times or more).
/// Returns the order of the nodes that makes every run consecutive (order[new] = old) and where each run starts in it;
/// a node on its own is a run of one.
pub fn thin_runs(g: &Graph, x: &[f64]) -> (Vec<u32>, Vec<u32>) {
    let nn = g.ptr.len() - 1;
    let d2 = |i: usize, j: usize| -> f64 { let mut s = 0.0; for d in 0..3 { let t = x[3 * i + d] - x[3 * j + d]; s += t * t; } s };
    let mut near = vec![f64::INFINITY; nn]; let mut line = vec![false; nn];
    for i in 0..nn { for &m in &g.list[g.ptr[i]..g.ptr[i + 1]] { let d = d2(i, m as usize); if d < near[i] { near[i] = d; } } }
    for i in 0..nn {
        let (mut tight, mut gap) = (0, true);
        for &m in &g.list[g.ptr[i]..g.ptr[i + 1]] { let d = d2(i, m as usize); if d <= 1.5 * near[i] { tight += 1; } else if d < 3.0 * near[i] { gap = false; } }
        line[i] = (tight == 1 || tight == 2) && gap;
    }
    let link = |i: usize, m: usize| -> bool { line[i] && line[m] && { let d = d2(i, m); d <= 1.5 * near[i] && d <= 1.5 * near[m] } };
    // walk each chain from one of its ends, cutting it into runs of RUN_MAX nodes at most
    let mut run = vec![u32::MAX; nn]; let mut mem: Vec<u32> = Vec::new(); let mut rptr: Vec<u32> = vec![0];
    for pass in 0..2 {
        for i in 0..nn {
            if !line[i] || run[i] != u32::MAX { continue; }
            let links = g.list[g.ptr[i]..g.ptr[i + 1]].iter().filter(|&&m| link(i, m as usize)).count();
            if links == 0 || (pass == 0 && links > 1) { continue; }
            let mut cur = i; let mut count = 0;
            loop {
                run[cur] = rptr.len() as u32 - 1; mem.push(cur as u32); count += 1;
                let next = g.list[g.ptr[cur]..g.ptr[cur + 1]].iter().find(|&&m| run[m as usize] == u32::MAX && link(cur, m as usize));
                match next { Some(&m) => { if count == RUN_MAX { rptr.push(mem.len() as u32); count = 0; } cur = m as usize; }, None => break }
            }
            rptr.push(mem.len() as u32);
        }
    }
    let mut order: Vec<u32> = Vec::with_capacity(nn); let mut start: Vec<u32> = Vec::with_capacity(nn + 1); let mut out = vec![false; rptr.len()];
    for i in 0..nn {
        let r = run[i];
        if r == u32::MAX { start.push(order.len() as u32); order.push(i as u32); }
        else if !out[r as usize] { out[r as usize] = true; start.push(order.len() as u32); order.extend_from_slice(&mem[rptr[r as usize] as usize..rptr[r as usize + 1] as usize]); }
    }
    start.push(nn as u32);
    (order, start)
}

/// The runs of nodes smoothed together at the model's own level: nodes ptr[c]..ptr[c + 1], and the inverse of the matrix
/// cut down to them (single precision, n x n at inv[off[c]..] for the n = 3 x nodes unknowns of the run).
pub struct Runs { pub ptr: Vec<u32>, pub off: Vec<usize>, pub inv: Vec<f32>,
    /// blocks between nodes of different runs, each used twice in a sweep
    far: usize }
impl Runs {
    /// None when a run's own matrix is not positive definite.
    pub fn new(a: &SymBlocks<f64>, ptr: &[u32]) -> Option<Runs> {
        let nc = ptr.len() - 1; let mut off = Vec::with_capacity(nc + 1); let mut total = 0usize;
        for c in 0..nc { off.push(total); let n = (ptr[c + 1] - ptr[c]) as usize * 3; total += n * n; }
        off.push(total);
        let mut inv = vec![0f32; total]; let top = 3 * RUN_MAX; let mut m = vec![0.0f64; top * top]; let mut e = vec![0.0f64; top * top];
        for c in 0..nc {
            let (c0, c1) = (ptr[c] as usize, ptr[c + 1] as usize); let n = (c1 - c0) * 3;
            if c1 - c0 > RUN_MAX { return None; }
            let m = &mut m[..n * n]; let e = &mut e[..n * n]; m.fill(0.0);
            for i in c0..c1 { for p in a.ptr[i]..a.ptr[i + 1] {
                let j = a.col[p] as usize; if j >= c1 { break; }
                for r in 0..3 { for q in 0..3 { let v = a.val[p * 9 + r * 3 + q]; m[((i - c0) * 3 + r) * n + (j - c0) * 3 + q] = v; m[((j - c0) * 3 + q) * n + (i - c0) * 3 + r] = v; } }
            } }
            if !chol(m, n) { return None; }
            for q in 0..n { for r in 0..n { e[r * n + q] = if r == q { 1.0 } else { 0.0 }; } chol_solve(m, n, e, q, n); }
            let o = off[c];
            for r in 0..n { for q in 0..n { inv[o + r * n + q] = ((e[r * n + q] + e[q * n + r]) / 2.0) as f32; } }
        }
        let mut far = 0; for c in 0..nc { for i in ptr[c] as usize..ptr[c + 1] as usize { for p in a.ptr[i] + 1..a.ptr[i + 1] { if a.col[p] >= ptr[c + 1] { far += 1; } } } }
        Some(Runs { ptr: ptr.to_vec(), off, inv, far })
    }
    pub fn bytes(&self) -> f64 { (self.inv.len() * 4 + self.off.len() * 8 + self.ptr.len() * 4) as f64 }
    /// Operations of one sweep, down or up.
    fn ops(&self, n: usize) -> f64 { (2 * self.inv.len() + 36 * self.far + n) as f64 }
    #[inline] fn solve(&self, c: usize, n: usize, s: &[f64], x: &mut [f64]) {
        let inv = &self.inv[self.off[c]..self.off[c] + n * n];
        for r in 0..n { let row = &inv[r * n..r * n + n]; let mut v = 0.0; for k in 0..n { v += row[k] as f64 * s[k]; } x[r] = v; }
    }
    /// Gauss-Seidel forwards over the runs from x = 0, then what is left of rhs (the same two steps as `fwd0` and `left0`).
    fn down(&self, a: &SymBlocks<f64>, rhs: &[f64], x: &mut [f64], res: &mut [f64], t: &mut [f64]) {
        t.fill(0.0); let mut s = [0.0f64; 3 * RUN_MAX]; ops(self.ops(rhs.len()));
        for c in 0..self.ptr.len() - 1 {
            let (c0, c1) = (self.ptr[c] as usize, self.ptr[c + 1] as usize); let n = (c1 - c0) * 3;
            for k in 0..n { s[k] = rhs[c0 * 3 + k] - t[c0 * 3 + k]; }
            self.solve(c, n, &s[..n], &mut x[c0 * 3..c0 * 3 + n]);
            for i in c0..c1 {
                let xi = [x[i * 3], x[i * 3 + 1], x[i * 3 + 2]];
                for p in a.ptr[i] + 1..a.ptr[i + 1] {
                    let j = a.col[p] as usize; if j < c1 { continue; }
                    let blk = &a.val[p * 9..p * 9 + 9]; let tj = &mut t[j * 3..j * 3 + 3];
                    for q in 0..3 { tj[q] += blk[q] * xi[0] + blk[3 + q] * xi[1] + blk[6 + q] * xi[2]; }
                }
            }
        }
        for c in 0..self.ptr.len() - 1 {
            let (c0, c1) = (self.ptr[c] as usize, self.ptr[c + 1] as usize);
            for i in c0..c1 {
                let mut v = [0.0f64; 3];
                for p in a.ptr[i] + 1..a.ptr[i + 1] {
                    let j = a.col[p] as usize; if j < c1 { continue; }
                    let blk = &a.val[p * 9..p * 9 + 9]; let xj = &x[j * 3..j * 3 + 3];
                    for r in 0..3 { v[r] -= blk[r * 3] * xj[0] + blk[r * 3 + 1] * xj[1] + blk[r * 3 + 2] * xj[2]; }
                }
                res[i * 3..i * 3 + 3].copy_from_slice(&v);
            }
        }
    }
    /// Gauss-Seidel backwards over the runs.
    fn up(&self, a: &SymBlocks<f64>, rhs: &[f64], x: &mut [f64], t: &mut [f64]) {
        t.fill(0.0); let mut s = [0.0f64; 3 * RUN_MAX]; let nc = self.ptr.len() - 1; ops(self.ops(rhs.len()));
        for c in 0..nc {
            let (c0, c1) = (self.ptr[c] as usize, self.ptr[c + 1] as usize);
            for i in c0..c1 {
                let xi = [x[i * 3], x[i * 3 + 1], x[i * 3 + 2]];
                for p in a.ptr[i] + 1..a.ptr[i + 1] {
                    let j = a.col[p] as usize; if j < c1 { continue; }
                    let blk = &a.val[p * 9..p * 9 + 9]; let tj = &mut t[j * 3..j * 3 + 3];
                    for q in 0..3 { tj[q] += blk[q] * xi[0] + blk[3 + q] * xi[1] + blk[6 + q] * xi[2]; }
                }
            }
        }
        for c in (0..nc).rev() {
            let (c0, c1) = (self.ptr[c] as usize, self.ptr[c + 1] as usize); let n = (c1 - c0) * 3;
            for i in c0..c1 {
                let mut v = [rhs[i * 3] - t[i * 3], rhs[i * 3 + 1] - t[i * 3 + 1], rhs[i * 3 + 2] - t[i * 3 + 2]];
                for p in a.ptr[i] + 1..a.ptr[i + 1] {
                    let j = a.col[p] as usize; if j < c1 { continue; }
                    let blk = &a.val[p * 9..p * 9 + 9]; let xj = &x[j * 3..j * 3 + 3];
                    for r in 0..3 { v[r] -= blk[r * 3] * xj[0] + blk[r * 3 + 1] * xj[1] + blk[r * 3 + 2] * xj[2]; }
                }
                s[(i - c0) * 3..(i - c0) * 3 + 3].copy_from_slice(&v);
            }
            self.solve(c, n, &s[..n], &mut x[c0 * 3..c0 * 3 + n]);
        }
    }
}
/// Gauss-Seidel over the runs, there and back, as a preconditioner by itself (the fallback when no levels can be made).
pub struct RunSweep<'a> { pub a: &'a SymBlocks<f64>, pub runs: Runs, work: RefCell<(Vec<f64>, Vec<f64>)> }
impl<'a> RunSweep<'a> {
    pub fn new(a: &'a SymBlocks<f64>, runs: Runs) -> RunSweep<'a> { let n = a.nn * 3; RunSweep { a, runs, work: RefCell::new((vec![0.0; n], vec![0.0; n])) } }
}
impl<'a> Precond for RunSweep<'a> {
    fn apply(&self, r: &[f64], z: &mut [f64]) { let mut w = self.work.borrow_mut(); let (res, t) = &mut *w; self.runs.down(self.a, r, z, res, t); self.runs.up(self.a, r, z, t); }
}

struct Work { rhs: Vec<Vec<f64>>, x: Vec<Vec<f64>>, res: Vec<Vec<f64>>, t: Vec<Vec<f64>> }

/// The levels under a model's matrix. The model's own matrix (level 0) stays with the caller and is borrowed for each cycle.
pub struct Amg<'a> {
    fine: &'a SymBlocks<f64>,
    runs: Runs,                  // level 0
    mats: Vec<SymBlocks<f64>>,   // levels 1, 2, ...
    dinv: Vec<Vec<f32>>,         // levels 1, 2, ... (not the last)
    prol: Vec<Prol>,             // level l to l + 1
    last: Vec<f64>, nlast: usize, // dense factor of the last level
    work: RefCell<Work>,         // rhs and x from level 1 on, res and t from level 0 on
    pub levels: usize, pub bytes: f64,
}

/// Groups stop being made when a level has this many nodes or fewer; it is then solved exactly.
const LAST_NODES: usize = 50;
/// A last level larger than this (unknowns) is refused: the dense factor would cost too much.
const LAST_MAX: usize = 1500;

impl<'a> Amg<'a> {
    /// Build the levels for matrix `a` (held unknowns as identity rows). `x`: three coordinates per node; `fix`: the held
    /// unknowns; `runs`: where each run of nodes smoothed together starts (see `thin_runs`), all in the matrix's numbering.
    /// Err gives the runs back when no useful levels can be made (the caller then falls back on a simpler preconditioner).
    pub fn build(a: &'a SymBlocks<f64>, x: &[f64], fix: &[u8], runs: Runs) -> Result<Amg<'a>, Runs> {
        if a.b != 3 { return Err(runs); }
        match Amg::levels(a, x, fix, &runs.ptr) {
            Some((mats, dinv, prol, last, n)) => {
                let nn = a.nn; let mut w = Work { rhs: Vec::new(), x: Vec::new(), res: Vec::new(), t: Vec::new() };
                let mut bytes = runs.bytes() + (n * n * 8) as f64 + (nn * 3 * 8 * 2) as f64;
                w.res.push(vec![0.0; nn * 3]); w.t.push(vec![0.0; nn * 3]);
                for l in 1..=prol.len() {
                    let m = mats[l - 1].nn * 6; w.rhs.push(vec![0.0; m]); w.x.push(vec![0.0; m]); bytes += mats[l - 1].bytes() + (m * 8 * 2) as f64;
                    if l < prol.len() { w.res.push(vec![0.0; m]); w.t.push(vec![0.0; m]); bytes += (dinv[l - 1].len() * 4 + m * 8 * 2) as f64; }
                }
                for p in &prol { bytes += p.bytes(); }
                let levels = prol.len() + 1;
                #[cfg(not(target_arch = "wasm32"))]
                trace(&format!("ready: {} levels, nodes {:?}, {} runs for {} nodes, {:.1} MB", levels, mats.iter().map(|m| m.nn).collect::<Vec<_>>(), runs.ptr.len() - 1, nn, bytes / 1e6));
                Ok(Amg { fine: a, runs, mats, dinv, prol, last, nlast: n, work: RefCell::new(w), levels, bytes })
            }
            None => Err(runs),
        }
    }
    fn levels(a: &SymBlocks<f64>, x: &[f64], fix: &[u8], runs: &[u32]) -> Option<(Vec<SymBlocks<f64>>, Vec<Vec<f32>>, Vec<Prol>, Vec<f64>, usize)> {
        let nn = a.nn;
        // the six rigid body movements of the whole model: what the levels must be able to represent exactly
        let (mut lo, mut hi) = ([f64::INFINITY; 3], [f64::NEG_INFINITY; 3]);
        for i in 0..nn { for d in 0..3 { let c = x[3 * i + d]; if c < lo[d] { lo[d] = c; } if c > hi[d] { hi[d] = c; } } }
        let mid = [(lo[0] + hi[0]) / 2.0, (lo[1] + hi[1]) / 2.0, (lo[2] + hi[2]) / 2.0];
        let size = (hi[0] - lo[0]).max(hi[1] - lo[1]).max(hi[2] - lo[2]); let sc = if size > 0.0 { 1.0 / size } else { 1.0 };
        trace("start");
        let mut dinv: Vec<Vec<f32>> = Vec::new(); let mut prol = Vec::new(); let mut mats: Vec<SymBlocks<f64>> = Vec::new();
        let (p, ac, next) = { let d0 = a.diag_inverse()?; make_level(a, &d0, &Rigid::Solid { x, fix, mid, sc }, runs)? };
        prol.push(p); mats.push(ac); let mut rigid = next;
        loop {
            let cur = mats.last().unwrap();
            if cur.nn <= LAST_NODES || mats.len() >= 12 { break; }
            let di = cur.diag_inverse()?;
            let single: Vec<u32> = (0..=cur.nn as u32).collect();
            match make_level(cur, &di, &Rigid::Kept(&rigid), &single) {
                Some((p, ac, next)) if ac.nn * 10 <= cur.nn * 8 => { dinv.push(di); prol.push(p); mats.push(ac); rigid = next; }
                _ => break,
            }
        }
        trace("levels made");
        // the last level, dense
        let lastm = mats.last().unwrap(); let n = lastm.nn * 6;
        if n > LAST_MAX { return None; }
        let mut last = vec![0.0f64; n * n];
        for i in 0..lastm.nn { for p in lastm.ptr[i]..lastm.ptr[i + 1] {
            let j = lastm.col[p] as usize;
            for r in 0..6 { for c in 0..6 { let v = lastm.val[p * 36 + r * 6 + c]; last[(i * 6 + r) * n + j * 6 + c] = v; last[(j * 6 + c) * n + i * 6 + r] = v; } }
        } }
        if !chol(&mut last, n) { return None; }
        Some((mats, dinv, prol, last, n))
    }
}
impl<'a> Amg<'a> {
    /// Give the runs back, for a simpler preconditioner on the same matrix.
    pub fn into_runs(self) -> Runs { self.runs }
}
impl<'a> Precond for Amg<'a> {
    /// One cycle: z = (roughly) A^-1 r.
    fn apply(&self, r: &[f64], z: &mut [f64]) {
        let mut w = self.work.borrow_mut(); let w = &mut *w; let nl = self.prol.len();
        self.runs.down(self.fine, r, z, &mut w.res[0], &mut w.t[0]);
        self.prol[0].restrict(&w.res[0], &mut w.rhs[0]);
        for l in 1..nl {
            let (rh, rest) = w.rhs.split_at_mut(l);
            sweep_down(&self.mats[l - 1], &self.dinv[l - 1], &rh[l - 1], &mut w.x[l - 1], &mut w.res[l], &mut w.t[l]);
            self.prol[l].restrict(&w.res[l], &mut rest[0]);
        }
        w.x[nl - 1].copy_from_slice(&w.rhs[nl - 1]);
        chol_solve(&self.last, self.nlast, &mut w.x[nl - 1], 0, 1);
        for l in (1..nl).rev() {
            let (xl, xr) = w.x.split_at_mut(l);
            self.prol[l].prolong(&xr[0], &mut xl[l - 1]);
            sweep_up(&self.mats[l - 1], &self.dinv[l - 1], &w.rhs[l - 1], &mut xl[l - 1], &mut w.t[l]);
        }
        self.prol[0].prolong(&w.x[0], z);
        self.runs.up(self.fine, r, z, &mut w.t[0]);
    }
}

/// For every node, where the blocks under the diagonal of its row are kept (they are stored once, in the rows above).
struct Lower { ptr: Vec<usize>, row: Vec<u32>, pos: Vec<u32> }
fn lower<T: Store>(a: &SymBlocks<T>) -> Lower {
    let nn = a.nn; let mut ptr = vec![0usize; nn + 1];
    for i in 0..nn { for p in a.ptr[i] + 1..a.ptr[i + 1] { ptr[a.col[p] as usize + 1] += 1; } }
    for i in 0..nn { ptr[i + 1] += ptr[i]; }
    let mut at = ptr[..nn].to_vec(); let mut row = vec![0u32; ptr[nn]]; let mut pos = vec![0u32; ptr[nn]];
    for i in 0..nn { for p in a.ptr[i] + 1..a.ptr[i + 1] { let j = a.col[p] as usize; row[at[j]] = i as u32; pos[at[j]] = p as u32; at[j] += 1; } }
    Lower { ptr, row, pos }
}

/// The six rigid movements seen from a level, six numbers per unknown: worked out from the coordinates for the model's
/// own level (held unknowns do not move), kept in an array for the levels under it.
enum Rigid<'a> { Solid { x: &'a [f64], fix: &'a [u8], mid: [f64; 3], sc: f64 }, Kept(&'a [f64]) }
impl<'a> Rigid<'a> {
    #[inline] fn at(&self, i: usize, d: usize, b: usize, k: usize) -> f64 {
        match self {
            Rigid::Kept(v) => v[(i * b + d) * 6 + k],
            Rigid::Solid { x, fix, mid, sc } => {
                if fix[3 * i + d] != 0 { return 0.0; }
                if k < 3 { return if k == d { 1.0 } else { 0.0 }; }
                let p = |c: usize| (x[3 * i + c] - mid[c]) * sc;
                // rows of [0, pz, -py; -pz, 0, px; py, -px, 0]
                let (r, c) = (d, k - 3);
                if r == c { 0.0 } else { let o = 3 - r - c; let sign = if (c + 3 - r) % 3 == 1 { 1.0 } else { -1.0 }; sign * p(o) }
            }
        }
    }
}

/// One level down from matrix `a` (blocks of b): the prolongator, the next matrix (blocks of 6) and the rigid movements
/// seen from the next level. `rigid`: six numbers per unknown of this level. None when no groups can be made.
fn make_level<T: Store>(a: &SymBlocks<T>, dinv: &[f32], rigid: &Rigid, runs: &[u32]) -> Option<(Prol, SymBlocks<f64>, Vec<f64>)> {
    let (nn, b) = (a.nn, a.b); let bb = b * b; let w = b * 6;
    let low = lower(a);
    // how much two neighbours are tied: the size of their block against the two diagonal blocks (sums of squares)
    let norm2 = |p: usize| -> f64 { let mut s = 0.0; for t in 0..bb { let v = a.val[p * bb + t].get(); s += v * v; } s };
    let dn: Vec<f64> = (0..nn).map(|i| norm2(a.ptr[i]).sqrt()).collect();
    let mut strong = vec![0f32; a.col.len()];   // 0 for an empty block
    for i in 0..nn { for p in a.ptr[i] + 1..a.ptr[i + 1] { let j = a.col[p] as usize; let s = norm2(p); if s > 0.0 { strong[p] = (s / (dn[i] * dn[j])).sqrt().max(1e-30) as f32; } } }
    drop(dn);
    // groups, made of whole runs: first a run and all its neighbours wherever none of them is taken; then every run left
    // joins the group it is tied to most
    let nr = runs.len() - 1; let mut run_of = vec![0u32; nn];
    for c in 0..nr { for i in runs[c]..runs[c + 1] { run_of[i as usize] = c as u32; } }
    let mut ragg = vec![-1i32; nr]; let mut na = 0usize;
    for c in 0..nr {
        if ragg[c] >= 0 { continue; }
        let (mut free, mut any) = (true, false);
        'look: for i in runs[c] as usize..runs[c + 1] as usize {
            for p in a.ptr[i] + 1..a.ptr[i + 1] { if strong[p] > 0.0 { let d = run_of[a.col[p] as usize] as usize; if d != c { any = true; if ragg[d] >= 0 { free = false; break 'look; } } } }
            for q in low.ptr[i]..low.ptr[i + 1] { if strong[low.pos[q] as usize] > 0.0 { let d = run_of[low.row[q] as usize] as usize; if d != c { any = true; if ragg[d] >= 0 { free = false; break 'look; } } } }
        }
        if !free || !(any || runs[c + 1] - runs[c] > 1) { continue; }
        ragg[c] = na as i32;
        for i in runs[c] as usize..runs[c + 1] as usize {
            for p in a.ptr[i] + 1..a.ptr[i + 1] { if strong[p] > 0.0 { ragg[run_of[a.col[p] as usize] as usize] = na as i32; } }
            for q in low.ptr[i]..low.ptr[i + 1] { if strong[low.pos[q] as usize] > 0.0 { ragg[run_of[low.row[q] as usize] as usize] = na as i32; } }
        }
        na += 1;
    }
    if na == 0 { return None; }
    trace("groups");
    let first = ragg.clone();
    for c in 0..nr {
        if first[c] >= 0 { continue; }
        let (mut best, mut bs) = (-1i32, 0f32);
        for i in runs[c] as usize..runs[c + 1] as usize {
            for p in a.ptr[i] + 1..a.ptr[i + 1] { let g = first[run_of[a.col[p] as usize] as usize]; if g >= 0 && strong[p] > bs { bs = strong[p]; best = g; } }
            for q in low.ptr[i]..low.ptr[i + 1] { let g = first[run_of[low.row[q] as usize] as usize]; let s = strong[low.pos[q] as usize]; if g >= 0 && s > bs { bs = s; best = g; } }
        }
        ragg[c] = best;   // stays -1 for a node tied to nothing (held on every unknown, or on its own): the sweeps alone deal with it
    }
    let agg: Vec<i32> = (0..nn).map(|i| ragg[run_of[i] as usize]).collect();
    drop(ragg); drop(run_of);
    drop(first); drop(strong);
    // the rigid movements of each group, made orthonormal: columns of the first, unsmoothed prolongator (pt) and what is left over (next)
    let mut cnt = vec![0usize; na + 1]; for i in 0..nn { if agg[i] >= 0 { cnt[agg[i] as usize + 1] += 1; } }
    for g in 0..na { cnt[g + 1] += cnt[g]; }
    let mut members = vec![0u32; cnt[na]]; { let mut at = cnt[..na].to_vec(); for i in 0..nn { if agg[i] >= 0 { let g = agg[i] as usize; members[at[g]] = i as u32; at[g] += 1; } } }
    let mut pt = vec![0f32; nn * w]; let mut next = vec![0.0f64; na * 36]; let mut q: Vec<f64> = Vec::new();
    for g in 0..na {
        let mem = &members[cnt[g]..cnt[g + 1]]; let m = mem.len() * b;
        q.clear(); q.resize(m * 6, 0.0);   // column k at q[k * m ..]
        for (t, &i) in mem.iter().enumerate() { for d in 0..b { for k in 0..6 { q[k * m + t * b + d] = rigid.at(i as usize, d, b, k); } } }
        for k in 0..6 {
            let (before, rest) = q.split_at_mut(k * m); let v = &mut rest[..m];
            let orig = v.iter().map(|z| z * z).sum::<f64>().sqrt();
            for _pass in 0..2 { for c in 0..k {
                let qc = &before[c * m..c * m + m]; let mut s = 0.0; for t in 0..m { s += qc[t] * v[t]; }
                for t in 0..m { v[t] -= s * qc[t]; }
                next[(g * 6 + c) * 6 + k] += s;
            } }
            let nrm = v.iter().map(|z| z * z).sum::<f64>().sqrt();
            if orig > 0.0 && nrm > 1e-9 * orig { for z in v.iter_mut() { *z /= nrm; } next[(g * 6 + k) * 6 + k] = nrm; }
            else { v.fill(0.0); }
        }
        for (t, &i) in mem.iter().enumerate() { for d in 0..b { for k in 0..6 { pt[(i as usize * b + d) * 6 + k] = q[k * m + t * b + d] as f32; } } }
    }
    drop(members); drop(cnt);
    trace("rigid");
    // the largest eigenvalue of D^-1 A, by a few steps of the power method, for the smoothing weight
    let n = nn * b; let mut v = vec![0.0f64; n]; let mut y = vec![0.0f64; n]; let mut lcg = Lcg::new(4321);
    for z in v.iter_mut() { *z = lcg.next(); }
    let mut rho = 1.0;
    for _ in 0..12 {
        a.mul(&v, &mut y);
        let mut s2 = 0.0;
        for i in 0..nn { let d = &dinv[i * bb..i * bb + bb]; for r in 0..b { let mut s = 0.0; for c in 0..b { s += d[r * b + c] as f64 * y[i * b + c]; } v[i * b + r] = s; s2 += s * s; } }
        let nrm = s2.sqrt(); if !(nrm > 0.0) { break; }
        rho = nrm; for z in v.iter_mut() { *z /= nrm; }
    }
    drop(v); drop(y);
    trace("power");
    let omega = 4.0 / (3.0 * rho * 1.05);
    // the prolongator: P = (I - omega D^-1 A) pt, row by row
    let mut slot = vec![u32::MAX; na]; let mut touched: Vec<u32> = Vec::new(); let mut acc: Vec<f64> = Vec::new();
    // how many blocks it will hold at most, so that it is given its room once
    let mut most = 0usize;
    for i in 0..nn {
        let mut look = |j: usize| { let g = agg[j]; if g >= 0 && slot[g as usize] != i as u32 { slot[g as usize] = i as u32; most += 1; } };
        for pp in a.ptr[i]..a.ptr[i + 1] { look(a.col[pp] as usize); }
        for qq in low.ptr[i]..low.ptr[i + 1] { look(low.row[qq] as usize); }
    }
    slot.fill(u32::MAX);
    let mut p = Prol { rb: b, ptr: vec![0usize; nn + 1], col: Vec::with_capacity(most), val: Vec::with_capacity(most * w) };
    let mut tmp = [0.0f64; 36];
    for i in 0..nn {
        touched.clear(); acc.clear();
        let take = |j: usize, blk: &[T], tr: bool, slot: &mut [u32], touched: &mut Vec<u32>, acc: &mut Vec<f64>| {
            let g = agg[j]; if g < 0 { return; } let g = g as usize;
            if slot[g] == u32::MAX { slot[g] = touched.len() as u32; touched.push(g as u32); acc.resize(acc.len() + w, 0.0); }
            let o = slot[g] as usize * w; let pj = &pt[j * w..j * w + w];
            for r in 0..b { for c in 0..b { let v = if tr { blk[c * b + r].get() } else { blk[r * b + c].get() }; if v != 0.0 { for k in 0..6 { acc[o + r * 6 + k] += v * pj[c * 6 + k] as f64; } } } }
        };
        for pp in a.ptr[i]..a.ptr[i + 1] { take(a.col[pp] as usize, &a.val[pp * bb..pp * bb + bb], false, &mut slot, &mut touched, &mut acc); }
        for qq in low.ptr[i]..low.ptr[i + 1] { let pp = low.pos[qq] as usize; take(low.row[qq] as usize, &a.val[pp * bb..pp * bb + bb], true, &mut slot, &mut touched, &mut acc); }
        let d = &dinv[i * bb..i * bb + bb];
        for (s, &g) in touched.iter().enumerate() {
            let o = s * w;
            for r in 0..b { for k in 0..6 { let mut v = 0.0; for c in 0..b { v += d[r * b + c] as f64 * acc[o + c * 6 + k]; } tmp[r * 6 + k] = -omega * v; } }
            if agg[i] == g as i32 { for t in 0..w { tmp[t] += pt[i * w + t] as f64; } }
            if tmp[..w].iter().any(|v| *v != 0.0) { p.col.push(g); for t in 0..w { p.val.push(tmp[t] as f32); } }
            slot[g as usize] = u32::MAX;
        }
        p.ptr[i + 1] = p.col.len();
    }
    drop(pt); drop(agg); p.col.shrink_to_fit(); p.val.shrink_to_fit();
    trace("prolongator");
    // the next matrix, P' A P: first where its blocks are, then their values row by row of A
    let mut tptr = vec![0usize; na + 1]; for &g in &p.col { tptr[g as usize + 1] += 1; }
    for g in 0..na { tptr[g + 1] += tptr[g]; }
    let mut trow = vec![0u32; p.col.len()]; { let mut at = tptr[..na].to_vec(); for i in 0..nn { for pp in p.ptr[i]..p.ptr[i + 1] { let g = p.col[pp] as usize; trow[at[g]] = i as u32; at[g] += 1; } } }
    let mut ac = SymBlocks::<f64> { nn: na, b: 6, ptr: vec![0usize; na + 1], col: Vec::new(), val: Vec::new() };
    let mut mark = vec![u32::MAX; na]; let mut seen = vec![u32::MAX; nn];
    for g in 0..na {
        let s = ac.col.len(); ac.col.push(g as u32); mark[g] = g as u32;
        for &i in &trow[tptr[g]..tptr[g + 1]] {
            let i = i as usize;
            let visit = |j: usize, seen: &mut [u32], mark: &mut [u32], col: &mut Vec<u32>| {
                if seen[j] == g as u32 { return; } seen[j] = g as u32;
                for pp in p.ptr[j]..p.ptr[j + 1] { let h = p.col[pp] as usize; if h > g && mark[h] != g as u32 { mark[h] = g as u32; col.push(h as u32); } }
            };
            for pp in a.ptr[i]..a.ptr[i + 1] { visit(a.col[pp] as usize, &mut seen, &mut mark, &mut ac.col); }
            for qq in low.ptr[i]..low.ptr[i + 1] { visit(low.row[qq] as usize, &mut seen, &mut mark, &mut ac.col); }
        }
        ac.col[s + 1..].sort_unstable(); ac.ptr[g + 1] = ac.col.len();
    }
    drop(trow); drop(tptr); drop(seen); drop(mark);
    trace("pattern");
    ac.val = vec![0.0f64; ac.col.len() * 36];
    let mut blk6 = [0.0f64; 36];
    for i in 0..nn {
        if p.ptr[i] == p.ptr[i + 1] { continue; }
        // (A P) for row i: a block (b x 6) for every group reached
        touched.clear(); acc.clear();
        let take = |j: usize, blk: &[T], tr: bool, slot: &mut [u32], touched: &mut Vec<u32>, acc: &mut Vec<f64>| {
            for pp in p.ptr[j]..p.ptr[j + 1] {
                let g = p.col[pp] as usize;
                if slot[g] == u32::MAX { slot[g] = touched.len() as u32; touched.push(g as u32); acc.resize(acc.len() + w, 0.0); }
                let o = slot[g] as usize * w; let pj = &p.val[pp * w..pp * w + w];
                for r in 0..b { for c in 0..b { let v = if tr { blk[c * b + r].get() } else { blk[r * b + c].get() }; if v != 0.0 { for k in 0..6 { acc[o + r * 6 + k] += v * pj[c * 6 + k] as f64; } } } }
            }
        };
        for pp in a.ptr[i]..a.ptr[i + 1] { take(a.col[pp] as usize, &a.val[pp * bb..pp * bb + bb], false, &mut slot, &mut touched, &mut acc); }
        for qq in low.ptr[i]..low.ptr[i + 1] { let pp = low.pos[qq] as usize; take(low.row[qq] as usize, &a.val[pp * bb..pp * bb + bb], true, &mut slot, &mut touched, &mut acc); }
        for pp in p.ptr[i]..p.ptr[i + 1] {
            let g = p.col[pp]; let pi = &p.val[pp * w..pp * w + w];
            for (s, &h) in touched.iter().enumerate() {
                if h < g { continue; }
                let ap = &acc[s * w..s * w + w];
                for t in blk6.iter_mut() { *t = 0.0; }
                for r in 0..b { let api = &ap[r * 6..r * 6 + 6]; for k in 0..6 { let v = pi[r * 6 + k] as f64; if v != 0.0 { for c in 0..6 { blk6[k * 6 + c] += v * api[c]; } } } }
                let at = ac.find(g as usize, h) * 36;
                for t in 0..36 { ac.val[at + t] += blk6[t]; }
            }
        }
        for &g in touched.iter() { slot[g as usize] = u32::MAX; }
    }
    trace("product");
    // diagonal blocks exactly symmetric; an unknown no group could use (a movement the group cannot make) is taken out with a 1
    for g in 0..na {
        let o = ac.ptr[g] * 36;
        for r in 0..6 { for c in r + 1..6 { let v = (ac.val[o + r * 6 + c] + ac.val[o + c * 6 + r]) / 2.0; ac.val[o + r * 6 + c] = v; ac.val[o + c * 6 + r] = v; } }
        for r in 0..6 { if !(ac.val[o + r * 6 + r] > 0.0) { ac.val[o + r * 6 + r] = 1.0; } }
    }
    Some((p, ac, next))
}
