//! Sparse direct solver: Cholesky L L' over nodes in a fill-reducing order (minimum degree or nested dissection).
//! Only the factor is stored, so memory follows the fill, not the profile.
//!
//! Neighbouring columns of L with the same rows under them are kept together as one dense panel, and nearly all the work is
//! products of panels (the loops of `kern.rs`), which a processor does several times faster than one small block after another.
//! A panel holds its own triangle row by row without the upper half, then its rows under the diagonal, each row in one piece.
//! The factor is built panel by panel from the panels before it (left-looking), so nothing but the factor and one panel's
//! work space is ever held.
//!
//! The factor can be kept in single precision (SparseChol<f32>): half the memory, then used to precondition conjugate
//! gradients, which bring the answer back to full precision in a few steps. It is worked out in double precision either way.
use crate::amg::SymBlocks;
use crate::bcsr::{BlockCsr, Precond};
use crate::kern::{mul_abt, sub_atx, sub_atx_many, sub_ax, sub_ax_many, tri_bwd, tri_bwd_many, tri_fwd, tri_fwd_many, V2};
use crate::meter::{chol_ops, ops, span};
use crate::order::Graph;

/// How a factor entry is stored.
pub trait Store: Copy + Default {
    fn get(self) -> f64; fn put(v: f64) -> Self; const SIZE: usize;
    /// Two entries at p.
    unsafe fn load2(p: *const Self) -> V2;
}
impl Store for f64 { #[inline(always)] fn get(self) -> f64 { self } #[inline(always)] fn put(v: f64) -> f64 { v } const SIZE: usize = 8; #[inline(always)] unsafe fn load2(p: *const f64) -> V2 { V2::load(p) } }
impl Store for f32 { #[inline(always)] fn get(self) -> f64 { self as f64 } #[inline(always)] fn put(v: f64) -> f32 { v as f32 } const SIZE: usize = 4; #[inline(always)] unsafe fn load2(p: *const f32) -> V2 { V2::load32(p) } }

/// A panel is at most this wide (unknowns). It bounds the work space and keeps the products inside the processor's cache.
const WIDE: usize = 144;
/// The columns of a panel are finished this many at a time.
const STRIP: usize = 12;

pub struct SparseChol<T: Store = f64> {
    /// unknowns per node, nodes
    pub b: usize, pub nn: usize,
    /// perm[k]: the node eliminated k-th; place[node]: when a node is eliminated
    pub perm: Vec<u32>, pub place: Vec<u32>,
    /// panel s holds the columns first[s]..first[s + 1], its rows under them are rows[rptr[s]..rptr[s + 1]] (new numbering, rising)
    first: Vec<u32>, rptr: Vec<usize>, rows: Vec<u32>,
    /// where the numbers of panel s start in val: its triangle (n (n + 1) / 2 for n unknowns), then its rows
    vptr: Vec<usize>, pub val: Vec<T>,
    /// blocks under the diagonal that the elimination fills in, and the work of the factor (both before columns are put together)
    pub fill: usize, pub flops: f64,
}

/// The elimination tree of the graph in the order `perm`: parent[k] is the first column that column k changes (u32::MAX: none).
fn tree(g: &Graph, perm: &[u32], place: &[u32]) -> Vec<u32> {
    let nn = perm.len(); let mut parent = vec![u32::MAX; nn]; let mut up = vec![u32::MAX; nn];
    for j in 0..nn {
        let v = perm[j] as usize;
        for &m in &g.list[g.ptr[v]..g.ptr[v + 1]] {
            let mut i = place[m as usize] as usize; if i >= j { continue; }
            loop { let a = up[i]; if a == j as u32 { break; } up[i] = j as u32; if a == u32::MAX { parent[i] = j as u32; break; } i = a as usize; }
        }
    }
    parent
}
/// The same elimination with every branch of the tree in one piece: children right before their parent. The fill does not change.
fn by_branches(perm: &[u32], parent: &[u32]) -> Vec<u32> {
    let nn = perm.len(); let mut child = vec![u32::MAX; nn]; let mut next = vec![u32::MAX; nn]; let mut out = Vec::with_capacity(nn);
    for j in (0..nn).rev() { let p = parent[j]; if p != u32::MAX { next[j] = child[p as usize]; child[p as usize] = j as u32; } }
    let mut stack: Vec<u32> = Vec::new();
    for root in 0..nn {
        if parent[root] != u32::MAX { continue; }
        stack.push(root as u32);
        while let Some(&t) = stack.last() {
            let c = child[t as usize];
            if c != u32::MAX { child[t as usize] = next[c as usize]; stack.push(c); } else { out.push(perm[t as usize]); stack.pop(); }
        }
    }
    out
}

/// One panel while the structure is worked out: its columns, its rows, and how many of its blocks are zeros put in to join columns.
struct Pan { c0: usize, c1: usize, rows: Vec<u32>, zeros: f64 }

impl<T: Store> SparseChol<T> {
    /// Structure of the factor of a matrix on this graph (a node may be missing from its own list), b unknowns a node.
    /// Cheap; tells the memory and the work before any number is computed.
    pub fn plan(g: &Graph, b: usize, perm: Vec<u32>) -> SparseChol<T> { SparseChol::plan_under(g, b, perm, f64::INFINITY).unwrap() }
    /// The same for an order that is wanted only if it needs less work than `most_work`: None as soon as that is reached.
    pub fn plan_under(g: &Graph, b: usize, perm: Vec<u32>, most_work: f64) -> Option<SparseChol<T>> {
        let nn = perm.len(); let mut place = vec![0u32; nn]; for (k, &v) in perm.iter().enumerate() { place[v as usize] = k as u32; }
        let perm = by_branches(&perm, &tree(g, &perm, &place)); for (k, &v) in perm.iter().enumerate() { place[v as usize] = k as u32; }
        let most = (WIDE / b).max(1); let mut pans: Vec<Pan> = Vec::new();
        // kids[j]: the panels finished so far whose first row under the diagonal is j
        let mut kids: Vec<Vec<u32>> = vec![Vec::new(); nn]; let mut mark = vec![u32::MAX; nn];
        let mut done: Vec<Pan> = Vec::new(); let (mut fill, mut flops) = (0usize, 0.0);
        // `pans` is the stack of panels that later columns may still join; a panel is final once one that does not take it in follows it
        for j in 0..nn {
            let mut rows: Vec<u32> = Vec::new(); mark[j] = j as u32; let v = perm[j] as usize;
            for &m in &g.list[g.ptr[v]..g.ptr[v + 1]] { let i = place[m as usize]; if i as usize > j && mark[i as usize] != j as u32 { mark[i as usize] = j as u32; rows.push(i); } }
            for c in std::mem::take(&mut kids[j]) { for &i in &pans[c as usize].rows { if i as usize > j && mark[i as usize] != j as u32 { mark[i as usize] = j as u32; rows.push(i); } } }
            rows.sort_unstable(); fill += rows.len(); let c = rows.len() as f64 + 1.0; flops += c * c * (b * b * b) as f64; if flops >= most_work { return None; }
            let mut p = Pan { c0: j, c1: j + 1, rows, zeros: 0.0 };
            // join the panel right before this one while its columns end here, its rows start here and few zeros come in
            while let Some(q) = pans.last() {
                if q.c1 != p.c0 || q.rows.first().map_or(true, |&r| r as usize >= p.c1) { break; }
                let n = p.c1 - q.c0; if n > most { break; }
                let zeros = p.zeros + q.zeros + ((q.c1 - q.c0) * (p.c1 - p.c0 + p.rows.len() - q.rows.len())) as f64;
                let all = (n * (n + 1)) as f64 / 2.0 + (n * p.rows.len()) as f64; let share = zeros / all; let wide = n * b;
                if !(zeros == 0.0 || (wide <= 24 && share < 0.4) || (wide <= 48 && share < 0.15) || share < 0.06) { break; }
                p.c0 = q.c0; p.zeros = zeros; pans.pop();
            }
            if let Some(&r) = p.rows.first() { kids[r as usize].push(pans.len() as u32); }
            pans.push(p);
        }
        done.append(&mut pans); drop(kids); drop(mark);
        let mut first = Vec::with_capacity(done.len() + 1); let mut rptr = vec![0usize]; let mut vptr = vec![0usize]; let mut rows = Vec::with_capacity(done.iter().map(|p| p.rows.len()).sum());
        for p in done { let n = (p.c1 - p.c0) * b; first.push(p.c0 as u32); vptr.push(vptr[vptr.len() - 1] + n * (n + 1) / 2 + p.rows.len() * b * n); rows.extend_from_slice(&p.rows); rptr.push(rows.len()); }
        first.push(nn as u32);
        Some(SparseChol { b, nn, perm, place, first, rptr, rows, vptr, val: Vec::new(), fill, flops })
    }
    /// The same from a block matrix (its own nodes in its lists or not).
    pub fn symbolic(a: &BlockCsr, perm: Vec<u32>) -> SparseChol<T> { let g = Graph { ptr: a.ptr.clone(), list: a.col.clone() }; SparseChol::plan(&g, a.b, perm) }
    pub fn panels(&self) -> usize { self.first.len() - 1 }
    pub fn bytes(&self) -> f64 { (self.vptr[self.panels()] * T::SIZE + (self.rows.len() + 2 * self.nn + self.first.len()) * 4 + (self.rptr.len() + self.vptr.len()) * 8) as f64 }
    /// The same structure, to be factored with another storage.
    pub fn restore<U: Store>(self) -> SparseChol<U> {
        SparseChol { b: self.b, nn: self.nn, perm: self.perm, place: self.place, first: self.first, rptr: self.rptr, rows: self.rows, vptr: self.vptr, val: Vec::new(), fill: self.fill, flops: self.flops }
    }

    /// Numbers, from a matrix with full rows. Err(node): a pivot at that node (original numbering) is not safely positive; Err(-2): stopped.
    pub fn factor(&mut self, a: &BlockCsr, progress: &mut dyn FnMut(f64) -> bool) -> Result<(), i64> {
        let b = self.b; let bb = b * b; self.val = Vec::new(); self.val.resize(self.vptr[self.panels()], T::default());
        let (perm, place) = (std::mem::take(&mut self.perm), std::mem::take(&mut self.place));
        let r = self.run(&mut |j, put: &mut dyn FnMut(usize, &[f64])| { let v = perm[j] as usize; for p in a.ptr[v]..a.ptr[v + 1] { let i = place[a.col[p] as usize] as usize; if i >= j { put(i, &a.val[p * bb..p * bb + bb]); } } }, false, progress);
        self.perm = perm; self.place = place;
        r.map_err(|e| if e >= 0 { self.perm[e as usize] as i64 } else { e })
    }
    /// The same from a half matrix whose rows are in the factor's own order already (held unknowns as identity rows).
    pub fn factor_sym(&mut self, a: &SymBlocks<f64>, progress: &mut dyn FnMut(f64) -> bool) -> Result<(), i64> {
        let bb = self.b * self.b; self.val = Vec::new(); self.val.resize(self.vptr[self.panels()], T::default());
        // row j of the half holds the blocks (j, i) for i >= j, which is what a column of the factor asks for
        self.run(&mut |j, put: &mut dyn FnMut(usize, &[f64])| { for p in a.ptr[j]..a.ptr[j + 1] { put(a.col[p] as usize, &a.val[p * bb..p * bb + bb]); } }, false, progress).map_err(|e| if e >= 0 { self.perm[e as usize] as i64 } else { e })
    }
    /// The columns of the matrix come from `col(j, put)`: put(i, block) for every i >= j, the block (row j, column i) of the matrix, row by row.
    /// With `own` they are in `val` already (see `begin` and `add`) and `col` is not called.
    fn run(&mut self, col: &mut dyn FnMut(usize, &mut dyn FnMut(usize, &[f64])), own: bool, progress: &mut dyn FnMut(f64) -> bool) -> Result<(), i64> {
        let _busy = span();
        let (nn, b) = (self.nn, self.b); let ns = self.panels(); let (first, rptr, rows, vptr) = (&self.first, &self.rptr, &self.rows, &self.vptr);
        let mut of = vec![0u32; nn]; for s in 0..ns { for j in first[s]..first[s + 1] { of[j as usize] = s as u32; } }
        let mut at = vec![0u32; nn];   // where a node sits among the rows of the panel at hand
        // the panels before that still have rows to come, listed under the panel of their next row
        let mut head = vec![u32::MAX; ns]; let mut next = vec![u32::MAX; ns]; let mut pos = vec![0usize; ns];
        let mut w: Vec<f64> = Vec::new(); let mut c: Vec<f64> = Vec::new(); let mut d0: Vec<f64> = Vec::new();
        // progress is the share of the work done, not of the columns: the last few columns are most of the work
        let share = |n: usize, k: usize, m: usize| n as f64 * (m as f64 - k as f64 / 2.0) * k as f64;
        let total: f64 = (0..ns).map(|s| { let n = (first[s + 1] - first[s]) as usize * b; let r = (rptr[s + 1] - rptr[s]) * b; share(n, r, r) + share(n, n, n + r) }).sum(); let (mut done, mut said) = (0.0, 0.0);
        for s in 0..ns {
            let (c0, c1) = (first[s] as usize, first[s + 1] as usize); let own_rows = &rows[rptr[s]..rptr[s + 1]]; let nc = c1 - c0; let n = nc * b; let m = n + own_rows.len() * b;
            for j in c0..c1 { at[j] = (j - c0) as u32; } for (t, &r) in own_rows.iter().enumerate() { at[r as usize] = (nc + t) as u32; }
            // the panel as a full table: m rows of n
            w.clear(); w.resize(m * n, 0.0);
            let (before, here) = self.val.split_at_mut(vptr[s]); let here = &mut here[..vptr[s + 1] - vptr[s]];
            if own { spread(here, &mut w, n); } else {
                for j in c0..c1 { let o = (j - c0) * b; col(j, &mut |i, blk| { let r0 = at[i] as usize * b; for r in 0..b { let row = &mut w[(r0 + r) * n + o..(r0 + r) * n + o + b]; for q in 0..b { row[q] += blk[q * b + r]; } } }); }
            }
            d0.clear(); for i in 0..n { d0.push(w[i * n + i]); }
            // take off what the panels before it carry over
            let mut d = head[s];
            while d != u32::MAX {
                let e = d as usize; d = next[e]; let er = &rows[rptr[e]..rptr[e + 1]]; let p0 = pos[e]; let mut p1 = p0; while p1 < er.len() && (er[p1] as usize) < c1 { p1 += 1; }
                let en = (first[e + 1] - first[e]) as usize * b; let base = vptr[e] + en * (en + 1) / 2; let (mm, k) = ((er.len() - p0) * b, (p1 - p0) * b);
                let l = &before[base + p0 * b * en..base + er.len() * b * en];
                if c.len() < mm * k { c.resize(mm * k, 0.0); }
                mul_abt(l, en, mm, l, en, k, en, &mut c, k, true); done += share(en, k, mm); ops((2 * en * (k * (k + 1) / 2 + (mm - k) * k)) as f64);
                off(&mut w, n, &c, k, b, &er[p0..], p1 - p0, &at);
                if p1 < er.len() { pos[e] = p1; let t = of[er[p1] as usize] as usize; next[e] = head[t]; head[t] = e as u32; }
            }
            if let Err(i) = finish(&mut w, n, m, &d0, &mut c) { return Err((c0 + i / b) as i64); }
            gather(&w, here, n); ops(chol_ops(n, m));
            if let Some(&r) = own_rows.first() { pos[s] = 0; let t = of[r as usize] as usize; next[s] = head[t]; head[t] = s as u32; }
            done += share(n, n, m); if done - said > 0.02 * total { said = done; if !progress((done / total).min(1.0)) { return Err(-2); } }
        }
        Ok(())
    }

    /// Operations of one solve: every number of the factor is used on the way there and on the way back.
    fn solve_ops(&self) -> f64 { 4.0 * self.val.len() as f64 - (2 * self.nn * self.b) as f64 + (self.rows.len() * self.b) as f64 }
    /// Solve in the factor's own order (x over all unknowns, the node eliminated k-th at k).
    pub fn solve_placed(&self, x: &mut [f64]) {
        let _busy = span(); ops(self.solve_ops());
        let b = self.b; let ns = self.panels(); let mut g: Vec<f64> = Vec::new();
        for s in 0..ns {
            let (c0, n, rows, tri, below) = self.panel(s); let (head, tail) = x.split_at_mut(c0 * b + n); let y = &mut head[c0 * b..]; let off0 = c0 * b + n;
            tri_fwd(tri, y); if rows.is_empty() { continue; }
            g.clear(); g.resize(rows.len() * b, 0.0); sub_ax(&mut g, below, n, y);
            for (t, &r) in rows.iter().enumerate() { let o = r as usize * b - off0; for q in 0..b { tail[o + q] += g[t * b + q]; } }
        }
        for s in (0..ns).rev() {
            let (c0, n, rows, tri, below) = self.panel(s); let (head, tail) = x.split_at_mut(c0 * b + n); let y = &mut head[c0 * b..]; let off0 = c0 * b + n;
            if !rows.is_empty() {
                g.clear(); for &r in rows { let o = r as usize * b - off0; g.extend_from_slice(&tail[o..o + b]); }
                sub_atx(y, below, &g);
            }
            tri_bwd(tri, y);
        }
    }
    /// First column, unknowns, rows under them, triangle and rows of numbers of a panel.
    #[inline] fn panel(&self, s: usize) -> (usize, usize, &[u32], &[T], &[T]) {
        let (c0, c1) = (self.first[s] as usize, self.first[s + 1] as usize); let n = (c1 - c0) * self.b; let v = &self.val[self.vptr[s]..self.vptr[s + 1]]; let (t, u) = v.split_at(n * (n + 1) / 2);
        (c0, n, &self.rows[self.rptr[s]..self.rptr[s + 1]], t, u)
    }
    /// Solve in place (x over all unknowns, original node numbering).
    pub fn solve(&self, x: &mut [f64]) {
        let b = self.b; let mut y = vec![0.0; self.nn * b];
        for (j, &v) in self.perm.iter().enumerate() { let v = v as usize; y[j * b..j * b + b].copy_from_slice(&x[v * b..v * b + b]); }
        self.solve_placed(&mut y);
        for (j, &v) in self.perm.iter().enumerate() { let v = v as usize; x[v * b..v * b + b].copy_from_slice(&y[j * b..j * b + b]); }
    }
    /// Solve for q right-hand sides at once, in place and in the factor's own order: x[(j * b + d) * q + c] is unknown d
    /// of the node eliminated j-th, right-hand side c. The factor is read once for all of them.
    pub fn solve_many(&self, x: &mut [f64], q: usize) {
        let _busy = span(); ops(self.solve_ops() * q as f64);
        let b = self.b; let bq = b * q; let ns = self.panels(); let mut g: Vec<f64> = Vec::new();
        for s in 0..ns {
            let (c0, n, rows, tri, below) = self.panel(s); let off0 = c0 * bq + n * q; let (head, tail) = x.split_at_mut(off0); let y = &mut head[c0 * bq..];
            tri_fwd_many(tri, y, n, q); if rows.is_empty() { continue; }
            g.clear(); g.resize(rows.len() * bq, 0.0); sub_ax_many(&mut g, below, rows.len() * b, n, y, q);
            for (t, &r) in rows.iter().enumerate() { let o = r as usize * bq - off0; let (to, from) = (&mut tail[o..o + bq], &g[t * bq..t * bq + bq]); for k in 0..bq { to[k] += from[k]; } }
        }
        for s in (0..ns).rev() {
            let (c0, n, rows, tri, below) = self.panel(s); let off0 = c0 * bq + n * q; let (head, tail) = x.split_at_mut(off0); let y = &mut head[c0 * bq..];
            if !rows.is_empty() {
                g.clear(); for &r in rows { let o = r as usize * bq - off0; g.extend_from_slice(&tail[o..o + bq]); }
                sub_atx_many(y, below, rows.len() * b, n, &g, q);
            }
            tri_bwd_many(tri, y, n, q);
        }
    }
}

/// A full-precision factor can be handed its matrix element by element, straight into the room of the factor: no second copy of it is held.
impl SparseChol<f64> {
    pub fn begin(&mut self) { self.val = Vec::new(); self.val.resize(self.vptr[self.panels()], 0.0); }
    /// Add an element matrix (ned x ned, row by row, symmetric) for the nodes `nodes` (original numbering). The rows and columns of unknowns
    /// marked in `fix` are left out. `of`: see `owners`.
    pub fn add(&mut self, nodes: &[u32], k: &[f64], fix: &[u8], of: &[u32]) {
        let b = self.b; let ned = nodes.len() * b;
        for c in 0..nodes.len() { for r in 0..nodes.len() { if self.place[nodes[r] as usize] >= self.place[nodes[c] as usize] { self.block(nodes[r], nodes[c], &k[r * b * ned + c * b..], ned, fix, of); } } }
    }
    /// Add one block: row by row at k (its rows `lead` apart), the rows for the unknowns of node nr, the columns for those of nc, which must not come later in the order.
    pub fn block(&mut self, nr: u32, nc: u32, k: &[f64], lead: usize, fix: &[u8], of: &[u32]) {
        let b = self.b; let (i, j) = (self.place[nr as usize], self.place[nc as usize]); let s = of[j as usize] as usize; let (c0, c1) = (self.first[s], self.first[s + 1]);
        let n = (c1 - c0) as usize * b; let jc = (j - c0) as usize * b; let (fr, fc) = (&fix[nr as usize * b..nr as usize * b + b], &fix[nc as usize * b..nc as usize * b + b]); let base = self.vptr[s];
        if i < c1 {
            for x in 0..b { if fr[x] != 0 { continue; } let ir = (i - c0) as usize * b + x; let o = base + ir * (ir + 1) / 2 + jc; for y in 0..if i == j { x + 1 } else { b } { if fc[y] == 0 { self.val[o + y] += k[x * lead + y]; } } }
        } else {
            let t = self.rows[self.rptr[s]..self.rptr[s + 1]].binary_search(&i).unwrap(); let o = base + n * (n + 1) / 2 + t * b * n + jc; let v = &mut self.val[o..o + (b - 1) * n + b];
            for x in 0..b { if fr[x] != 0 { continue; } for y in 0..b { if fc[y] == 0 { v[x * n + y] += k[x * lead + y]; } } }
        }
    }
    /// The panel of every column, for `add`.
    pub fn owners(&self) -> Vec<u32> { let mut of = vec![0u32; self.nn]; for s in 0..self.panels() { for j in self.first[s]..self.first[s + 1] { of[j as usize] = s as u32; } } of }
    /// Factor what `add` has gathered; the held unknowns get a 1 on the diagonal.
    pub fn factor_own(&mut self, fix: &[u8], progress: &mut dyn FnMut(f64) -> bool) -> Result<(), i64> {
        let b = self.b;
        for s in 0..self.panels() { let c0 = self.first[s] as usize; for j in c0..self.first[s + 1] as usize { let v = self.perm[j] as usize; for x in 0..b { if fix[v * b + x] != 0 { let i = (j - c0) * b + x; self.val[self.vptr[s] + i * (i + 1) / 2 + i] = 1.0; } } } }
        self.run(&mut |_, _| {}, true, progress).map_err(|e| if e >= 0 { self.perm[e as usize] as i64 } else { e })
    }
}

/// From the packed panel to the full table of n columns, and back.
fn spread<T: Store>(v: &[T], w: &mut [f64], n: usize) {
    let mut o = 0; for (i, row) in w.chunks_exact_mut(n).enumerate() { let k = (i + 1).min(n); for (x, y) in row[..k].iter_mut().zip(&v[o..o + k]) { *x = y.get(); } o += k; }
}
fn gather<T: Store>(w: &[f64], v: &mut [T], n: usize) {
    let mut o = 0; for (i, row) in w.chunks_exact(n).enumerate() { let k = (i + 1).min(n); for (x, y) in v[o..o + k].iter_mut().zip(&row[..k]) { *x = T::put(*y); } o += k; }
}
/// w -= c: the rows of c belong to the nodes er, its columns to the first kc of them; `at` tells where a node sits in w.
#[inline(never)]
fn off(w: &mut [f64], n: usize, c: &[f64], k: usize, b: usize, er: &[u32], kc: usize, at: &[u32]) {
    // columns that follow each other are taken in one go
    let mut runs: Vec<(usize, usize, usize)> = Vec::with_capacity(4);
    for t in 0..kc { let o = at[er[t] as usize] as usize * b; match runs.last_mut() { Some(r) if r.0 + r.2 == o => r.2 += b, _ => runs.push((o, t * b, b)) } }
    for (t, &r) in er.iter().enumerate() {
        let r0 = at[r as usize] as usize * b; let kk = if t < kc { (t + 1) * b } else { k };
        for x in 0..b {
            let (to, from) = (&mut w[(r0 + x) * n..(r0 + x) * n + n], &c[(t * b + x) * k..(t * b + x) * k + k]);
            for &(o, f, len) in &runs { if f >= kk { break; } let len = len.min(kk - f); for (p, q) in to[o..o + len].iter_mut().zip(&from[f..f + len]) { *p -= *q; } }
        }
    }
}
/// The columns of a full table (m rows of n) turned into those of the factor. Err(i): the pivot of column i is not safely positive.
fn finish(w: &mut [f64], n: usize, m: usize, d0: &[f64], c: &mut Vec<f64>) -> Result<(), usize> {
    let mut j0 = 0;
    while j0 < n {
        let j1 = (j0 + STRIP).min(n); let k = j1 - j0;
        if j0 > 0 {
            if c.len() < (m - j0) * k { c.resize((m - j0) * k, 0.0); }
            mul_abt(&w[j0 * n..], n, m - j0, &w[j0 * n..], n, k, j0, c, k, true);
            for i in j0..m { let (row, r) = (&mut w[i * n + j0..i * n + j1], &c[(i - j0) * k..(i - j0) * k + k]); for q in 0..k { row[q] -= r[q]; } }
        }
        // the strip itself, column by column
        for j in j0..j1 {
            let mut s = w[j * n + j]; for q in j0..j { let l = w[j * n + q]; s -= l * l; }
            if !(s > 1e-12 * d0[j].abs()) || !(d0[j] > 0.0) { return Err(j); }
            w[j * n + j] = s.sqrt();
            for i in j + 1..j1 { let mut t = w[i * n + j]; for q in j0..j { t -= w[i * n + q] * w[j * n + q]; } w[i * n + j] = t / w[j * n + j]; }
        }
        let mut t = [[0.0f64; STRIP]; STRIP]; for i in 0..k { for q in 0..i { t[i][q] = w[(j0 + i) * n + j0 + q]; } t[i][i] = 1.0 / w[(j0 + i) * n + j0 + i]; }
        strip(&mut w[j1 * n..m * n], n, j0, k, &t);
        j0 = j1;
    }
    Ok(())
}
/// The rows under a strip: each is taken through the strip's own triangle (its diagonal turned over in t).
#[inline(never)]
fn strip(w: &mut [f64], n: usize, j0: usize, k: usize, t: &[[f64; STRIP]; STRIP]) {
    for row in w.chunks_exact_mut(n) { let r = &mut row[j0..j0 + k]; for j in 0..k { let tj = &t[j]; let mut s = r[j]; for q in 0..j { s -= r[q] * tj[q]; } r[j] = s * tj[j]; } }
}

/// As a preconditioner it works in its own order: the matrix and the vectors of the conjugate gradients are put in that order once.
impl Precond for SparseChol<f32> {
    fn apply(&self, r: &[f64], z: &mut [f64]) { z.copy_from_slice(r); self.solve_placed(z); }
}
