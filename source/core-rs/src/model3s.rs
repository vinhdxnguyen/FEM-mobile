//! Plates, shells and solids: the model, linear static analysis and vibration modes.
use crate::amg::{thin_runs, Amg, RunSweep, Runs, SymBlocks};
use crate::bcsr::{pcg, BlockCsr, BlockJacobi};
use crate::dense::{chol, jacobi, Lcg};
use crate::element::{by_kind, Element, ElemOut, Mat};
use crate::order::{min_degree, nested_dissection, neighbours, Graph};
use crate::skyline::{Numbering, Skyline};
use crate::spchol::SparseChol;

pub const CAP: f64 = 1.2e9;
/// Memory a sparse factor may take before the automatic choice turns to the iterative solver (bytes).
pub const SOFT_MEM: f64 = 300e6;
/// A solid model whose profile has more entries than this (32 MB) goes to the multigrid solver when the choice is automatic:
/// from there on it is several times quicker than the profile solver and takes a fraction of its memory. Below it the
/// profile solver stays: it takes a fraction of a second there, and gives the app's own examples the numbers they always had.
pub const SOLID_PROFILE: usize = 4_000_000;
/// A static solve needs every element matrix twice: to build K, and for the forces that go with the answer (residual and reactions).
/// Up to this many bytes the matrices of the first pass are kept for the second instead of being worked out again.
pub const KEEP_MEM: usize = 16_000_000;

pub struct Model3s {
    pub kind: i32, pub elem: Box<dyn Element>,
    pub x: Vec<f64>, pub conn: Vec<u32>, pub emat: Vec<u32>, pub mats: Vec<Mat>, pub kd: f64,
    pub modes: Option<ModesState>,
    pub bad: std::cell::Cell<bool>,
    /// Parts that are not elements of the mesh: beams, rods, springs and stiff links between two nodes,
    /// and springs from one node to the ground.
    pub ext: Vec<Ext>,
}

/// A part joined to one or two nodes of the mesh, given by its stiffness in the model's own axes:
/// `k` is square over the unknowns of its nodes (nodes x unknowns per node), node after node.
/// `m` is its mass in the same layout, or empty when it has none.
pub struct Ext { pub nodes: Vec<u32>, pub k: Vec<f64>, pub m: Vec<f64> }
impl Ext {
    /// The mass that moves when the part is shifted along x as a whole.
    pub fn mass(&self, nd: usize) -> f64 {
        if self.m.is_empty() { return 0.0; }
        let nx = self.nodes.len() * nd; let mut t = 0.0;
        for a in 0..self.nodes.len() { for b in 0..self.nodes.len() { t += self.m[a * nd * nx + b * nd]; } }
        t
    }
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Fail { Empty = 1, NoSupport = 2, NoLoad = 3, Held = 4, Unstable = 5, IllCond = 6, TooBig = 7, Cancelled = 8, BadElem = 9, Lines = 10 }

pub struct Opts { pub cap: f64, pub method: i32, pub mem: f64, pub rtol: f64 }

/// What `solve_mg` hands back: the answer, the forces K U that go with it, and what it took.
struct Mg { u: Vec<f64>, fi: Vec<f64>, warp: f64, its: usize, bytes: f64 }
/// Memory the levels of the multigrid may take, as a share of the model's own matrix (they take about half of it).
const MG_SHARE: f64 = 0.75;
/// Steps multigrid is given before the simpler sweeps (or the profile solver) take over.
const MG_STEPS: usize = 2000;

pub struct SolveOut { pub u: Vec<f64>, pub r: Vec<f64>, pub residual: f64, pub n: usize, pub work: f64, pub size: f64, pub warp: f64, pub method: i32, pub iterations: usize, pub bytes: f64 }

pub enum Factored { Sky(Numbering, Vec<f64>), Sparse(SparseChol) }

pub struct MassEl { pub mm: Vec<f64>, pub mt: f64, pub mr: f64, pub nz: [f64; 3] }

/// What the rounds of the vibration modes keep. The q trial shapes are held row by row (row r, shape c at r * q + c) so that
/// one pass over the factor, the mass or the rows serves all of them. `row` gives the row of every unknown (-1 when held):
/// the equation number with the profile factor, the factor's own order with the sparse one, so nothing is renumbered in a round.
pub struct ModesState {
    pub fac: Factored, pub row: Vec<i32>, pub nr: usize, pub n: usize, pub work: f64, pub mass: Vec<MassEl>, pub eqs: Vec<i32>, pub total: f64, pub sig: f64,
    pub want: usize, pub q: usize, pub y: Vec<f64>, pub z: Vec<f64>, pub w: Vec<f64>,
    pub mu: Vec<f64>, pub last: Option<Vec<f64>>, pub it: usize, pub conv: bool, pub tol: f64, pub max_it: usize, pub nt: usize,
    pub fix: Vec<u8>, pub moved: usize, pub moved_at: usize,
}

impl Model3s {
    pub fn new(kind: i32, x: Vec<f64>, conn: Vec<u32>, emat: Vec<u32>, mats: Vec<Mat>, kd: f64) -> Model3s {
        Model3s { kind, elem: by_kind(kind), x, conn, emat, mats, kd, modes: None, bad: std::cell::Cell::new(false), ext: Vec::new() }
    }
    pub fn nen(&self) -> usize { self.elem.nen() }
    pub fn nd(&self) -> usize { self.elem.nd() }
    pub fn nn(&self) -> usize { self.x.len() / 3 }
    pub fn ne(&self) -> usize { self.conn.len() / self.nen() }
    pub fn mat(&self, e: usize) -> &Mat { &self.mats[if self.emat.is_empty() { 0 } else { self.emat[e] as usize }] }
    pub fn elem_x(&self, e: usize, out: &mut [f64]) {
        let nen = self.nen();
        for i in 0..nen { let n = self.conn[e * nen + i] as usize; out[3 * i..3 * i + 3].copy_from_slice(&self.x[3 * n..3 * n + 3]); }
    }
    pub fn elem_k(&self, e: usize) -> ElemOut { let mut xe = [0.0; 24]; self.elem_x(e, &mut xe); let o = self.elem.compute(&xe[..3 * self.nen()], self.mat(e), self.kd); if !o.ok { self.bad.set(true); } o }
    /// The stiffness alone, by the element's short way when it has one (see `Element::stiffness`). Returns the warp.
    pub fn elem_stiff(&self, e: usize, k: &mut [f64]) -> f64 { let mut xe = [0.0; 24]; self.elem_x(e, &mut xe); let (ok, warp) = self.elem.stiffness(&xe[..3 * self.nen()], self.mat(e), self.kd, k); if !ok { self.bad.set(true); } warp }
    /// The elements' nodes, followed by the nodes of the other parts written as if each were an element (its nodes repeated
    /// to fill the row), so that the node graph and the equation numbering see which nodes they join.
    pub fn conn_all(&self) -> std::borrow::Cow<'_, [u32]> {
        if self.ext.is_empty() { return std::borrow::Cow::Borrowed(&self.conn[..]); }
        let nen = self.nen(); let mut c = self.conn.clone();
        for x in &self.ext { for i in 0..nen { c.push(x.nodes[i.min(x.nodes.len() - 1)]); } }
        std::borrow::Cow::Owned(c)
    }
    pub fn graph(&self) -> Graph { neighbours(self.nn(), self.nen(), &self.conn_all()) }
    /// The block matrices and the sparse factor work in blocks: a node with its unknowns. A joined model (kind 2) splits every
    /// node in two blocks of three, its movements (block 2n) and its turns (2n + 1). A brick then joins the movements of its
    /// nodes alone, so the bricks of a joined model cost what they cost in a solid model, not four times the memory.
    /// The unknowns keep their numbers either way: unknown i sits in block i / bd at place i % bd.
    pub fn bd(&self) -> usize { if self.kind == 2 { 3 } else { self.nd() } }
    pub fn bn(&self) -> usize { if self.kind == 2 { 2 * self.nn() } else { self.nn() } }
    /// Which blocks every element and part joins, eight a row (a joined model only).
    fn block_rows(&self) -> Vec<u32> {
        let mut c: Vec<u32> = Vec::with_capacity((self.ne() + self.ext.len()) * 8);
        for e in 0..self.ne() {
            let r = &self.conn[e * 8..e * 8 + 8];
            if self.mat(e).t > 0.0 { for i in 0..4 { c.push(2 * r[i]); c.push(2 * r[i] + 1); } } else { for i in 0..8 { c.push(2 * r[i]); } }
        }
        for x in &self.ext { for i in 0..8 { c.push(2 * x.nodes[(i / 2).min(x.nodes.len() - 1)] + (i % 2) as u32); } }
        c
    }
    /// The graph of the blocks: the node graph, or for a joined model the graph of its split nodes.
    pub fn block_graph(&self) -> Graph { if self.kind == 2 { neighbours(self.bn(), 8, &self.block_rows()) } else { self.graph() } }
    /// Add an element matrix of a joined model (48 x 48) to the matrix of split nodes.
    fn add_split(&self, a: &mut BlockCsr, e: usize, k: &[f64]) {
        let r = &self.conn[e * 8..e * 8 + 8]; let mut pn = [0u32; 8]; let mut k24 = [0.0; 576];
        if self.mat(e).t > 0.0 {
            for i in 0..4 { pn[2 * i] = 2 * r[i]; pn[2 * i + 1] = 2 * r[i] + 1; }
            for i in 0..24 { k24[i * 24..i * 24 + 24].copy_from_slice(&k[i * 48..i * 48 + 24]); }
        } else {
            for i in 0..8 { pn[i] = 2 * r[i]; }
            for i in 0..8 { for c in 0..3 { for j in 0..8 { let (q, s) = ((i * 3 + c) * 24 + j * 3, (i * 6 + c) * 48 + j * 6); k24[q..q + 3].copy_from_slice(&k[s..s + 3]); } } }
        }
        a.add(&pn, &k24);
    }
    /// K U of the parts that are not elements, added to f; with `only`, in the held unknowns alone.
    fn ext_forces(&self, u: &[f64], f: &mut [f64], only: Option<&[u8]>) {
        let nd = self.nd();
        for x in &self.ext {
            let nx = x.nodes.len() * nd;
            for a in 0..nx {
                let qa = x.nodes[a / nd] as usize * nd + a % nd;
                if let Some(fx) = only { if fx[qa] == 0 { continue; } }
                let mut s = 0.0; for b in 0..nx { s += x.k[a * nx + b] * u[x.nodes[b / nd] as usize * nd + b % nd]; }
                f[qa] += s;
            }
        }
    }
    /// Structure of the sparse factor, on whichever order needs less work: minimum degree, or nested dissection by coordinates.
    pub fn sparse_symbolic(&self, g: &Graph) -> SparseChol {
        let (nn, nd) = (self.bn(), self.bd());
        let probe = BlockCsr { nn, b: nd, ptr: g.ptr.clone(), col: g.list.clone(), val: Vec::new() };
        let a = SparseChol::symbolic(&probe, min_degree(nn, g));
        // a joined model: the two blocks of a node sit at the node's place
        let xs: std::borrow::Cow<'_, [f64]> = if self.kind == 2 { let mut v = Vec::with_capacity(2 * self.x.len()); for c in self.x.chunks(3) { v.extend_from_slice(c); v.extend_from_slice(c); } std::borrow::Cow::Owned(v) } else { std::borrow::Cow::Borrowed(&self.x[..]) };
        let b = SparseChol::symbolic(&probe, nested_dissection(nn, g, &xs));
        if b.flops < a.flops { b } else { a }
    }
    pub fn numbering(&self, fix: &[u8]) -> Numbering { Numbering::best(self.nn(), self.nd(), self.nen(), &self.conn_all(), fix, &self.graph()) }

    /// Add shift * M to an element matrix (shells: no mass on the turn about the normal).
    fn add_mass(&self, el: &mut ElemOut, shift: f64) {
        let (nen, nd) = (self.nen(), self.nd()); let ned = nen * nd;
        for a in 0..nen { for b in 0..nen {
            let m = el.mm[a * nen + b] * shift;
            for c in 0..3 { el.k[(a * nd + c) * ned + b * nd + c] += m * el.mt; }
            if nd == 6 { for c in 0..3 { for d in 0..3 { el.k[(a * nd + 3 + c) * ned + b * nd + 3 + d] += m * el.mr * ((if c == d { 1.0 } else { 0.0 }) - el.nz[c] * el.nz[d]); } } }
        } }
    }
    /// Profile matrix for a numbering, with K + shift*M when shift is given. Returns (values, warp, mass cache).
    pub fn assemble_skyline(&self, num: &Numbering, shift: Option<f64>, mut keep: Option<&mut Vec<f64>>) -> (Vec<f64>, f64, Vec<MassEl>) {
        let (nen, nd) = (self.nen(), self.nd()); let ned = nen * nd;
        let mut val = vec![0.0; num.size()]; let mut idx = vec![0i32; ned]; let mut warp = 0f64; let mut cache = Vec::new();
        for e in 0..self.ne() {
            let mut el = self.elem_k(e);
            if el.warp > warp { warp = el.warp; }
            if let Some(v) = keep.as_mut() { v.extend_from_slice(&el.k); }
            for a in 0..nen { for b in 0..nd { idx[a * nd + b] = num.eq[self.conn[e * nen + a] as usize * nd + b]; } }
            if let Some(s) = shift { if s != 0.0 { self.add_mass(&mut el, s); } }
            for a in 0..ned {
                let ia = idx[a]; if ia < 0 { continue; } let ia = ia as usize; let base = num.ptr[ia] - num.first[ia];
                for b in 0..ned { let ib = idx[b]; if ib >= 0 && (ib as usize) <= ia { val[base + ib as usize] += el.k[a * ned + b]; } }
            }
            if shift.is_some() { cache.push(MassEl { mm: el.mm, mt: el.mt, mr: el.mr, nz: el.nz }); }
        }
        for x in &self.ext {
            let nx = x.nodes.len() * nd;
            for a in 0..nx {
                let ia = num.eq[x.nodes[a / nd] as usize * nd + a % nd]; if ia < 0 { continue; } let ia = ia as usize; let base = num.ptr[ia] - num.first[ia];
                for b in 0..nx {
                    let ib = num.eq[x.nodes[b / nd] as usize * nd + b % nd];
                    if ib >= 0 && (ib as usize) <= ia { val[base + ib as usize] += x.k[a * nx + b] + if x.m.is_empty() { 0.0 } else { shift.unwrap_or(0.0) * x.m[a * nx + b] }; }
                }
            }
        }
        (val, warp, cache)
    }
    /// Block sparse matrix of K (+ shift M) with the held unknowns replaced by identity rows.
    pub fn assemble_block(&self, g: &Graph, fix: &[u8], shift: Option<f64>, cache: &mut Option<Vec<MassEl>>, mut keep: Option<&mut Vec<f64>>) -> (BlockCsr, f64) {
        let nen = self.nen(); let split = self.kind == 2;
        let mut a = BlockCsr::from_graph(g, self.bn(), self.bd()); let mut warp = 0f64;
        for e in 0..self.ne() {
            let mut el = self.elem_k(e);
            if el.warp > warp { warp = el.warp; }
            if let Some(v) = keep.as_mut() { v.extend_from_slice(&el.k); }
            if let Some(s) = shift { if s != 0.0 { self.add_mass(&mut el, s); } }
            if split { self.add_split(&mut a, e, &el.k); } else { a.add(&self.conn[e * nen..e * nen + nen], &el.k); }
            if let Some(c) = cache.as_mut() { c.push(MassEl { mm: el.mm, mt: el.mt, mr: el.mr, nz: el.nz }); }
        }
        for x in &self.ext {
            let pn: Vec<u32> = if split { x.nodes.iter().flat_map(|&n| [2 * n, 2 * n + 1]).collect() } else { x.nodes.clone() };
            match shift { Some(s) if s != 0.0 && !x.m.is_empty() => { let km: Vec<f64> = x.k.iter().zip(&x.m).map(|(k, m)| k + s * m).collect(); a.add(&pn, &km); } _ => a.add(&pn, &x.k) }
        }
        a.hold(fix);
        (a, warp)
    }
    /// K with the held unknowns replaced by identity rows, upper triangle only (half the memory of `assemble_block`),
    /// in another numbering of the nodes: `order[new] = old`, `place[old] = new`; `fix` goes by the new numbers.
    pub fn assemble_sym(&self, g: &Graph, fix: &[u8], order: &[u32], place: &[u32]) -> (SymBlocks<f64>, f64) {
        let nen = self.nen(); let ned = nen * self.nd(); let mut k = vec![0.0; ned * ned]; let mut nodes = [0u32; 8];
        let mut a = SymBlocks::from_graph(g, self.nn(), self.nd(), order, place); let mut warp = 0f64;
        for e in 0..self.ne() {
            let w = self.elem_stiff(e, &mut k);
            if w > warp { warp = w; }
            for i in 0..nen { nodes[i] = place[self.conn[e * nen + i] as usize]; }
            a.add(&nodes[..nen], &k);
        }
        a.hold(fix);
        (a, warp)
    }
    /// Solids: conjugate gradients on K kept as one half, with multigrid as the preconditioner. Where multigrid does not fit
    /// the memory allowed, cannot be built or gets nowhere, Gauss-Seidel sweeps alone take over on the same matrix if
    /// `sweeps` allows; otherwise the answer is None, for the caller to turn to another solver.
    fn solve_mg(&self, g: Graph, fix: &[u8], f: &[f64], o: &Opts, sweeps: bool, progress: &mut dyn FnMut(i32, f64) -> bool) -> Result<Option<Mg>, Fail> {
        let nn = self.nn(); let nt = nn * 3;
        let ab = ((g.list.len() / 2 + nn) * 76 + nn * 8) as f64;
        let least = ab + (nn * 40) as f64 + (nt * 8 * 9) as f64;
        if least > o.mem { return Err(Fail::TooBig); }
        let levels = least + ab * MG_SHARE <= o.mem;
        if !levels && !sweeps { return Ok(None); }
        // the nodes through a thin wall are smoothed together: number them one after the other
        let (order, runs) = thin_runs(&g, &self.x);
        let mut place = vec![0u32; nn]; for (new, &old) in order.iter().enumerate() { place[old as usize] = new as u32; }
        let mut fx = vec![0u8; nt]; let mut fp = vec![0.0; nt]; let mut xp = vec![0.0; nt];
        for new in 0..nn { let old = order[new] as usize; for d in 0..3 { fx[new * 3 + d] = fix[old * 3 + d]; if fix[old * 3 + d] == 0 { fp[new * 3 + d] = f[old * 3 + d]; } xp[new * 3 + d] = self.x[old * 3 + d]; } }
        let (a, warp) = self.assemble_sym(&g, &fx, &order, &place);
        drop(g); drop(place);
        if !progress(2, 0.0) { return Err(Fail::Cancelled); }
        let runs = match Runs::new(&a, &runs) { Some(r) => r, None => return Err(Fail::Unstable) };
        let mut up = vec![0.0; nt]; let mut bytes = a.bytes() + (nt * 8 * 7) as f64; let mut its = 0;
        let built = if levels { Amg::build(&a, &xp, &fx, runs) } else { Err(runs) };
        drop(xp); drop(fx);
        let runs = match built {
            Ok(pre) => {
                bytes += pre.bytes;
                let mut cb = |it: usize, _rel: f64| progress(3, it as f64);
                let r = pcg(&a, &pre, &fp, &mut up, o.rtol, MG_STEPS, &mut cb);
                its = r.iterations;
                if r.ok { None } else if r.cancelled { return Err(Fail::Cancelled); } else { Some(pre.into_runs()) }
            }
            Err(runs) => Some(runs),
        };
        if let Some(runs) = runs {
            if !sweeps { return Ok(None); }
            bytes = bytes.max(a.bytes() + runs.bytes() + (nt * 8 * 9) as f64);
            let pre = RunSweep::new(&a, runs);
            let mut cb = |it: usize, _rel: f64| progress(3, (its + it) as f64);
            let r = pcg(&a, &pre, &fp, &mut up, o.rtol, 20 * nt + 1000, &mut cb);
            its += r.iterations;
            if !r.ok { return Err(if r.cancelled { Fail::Cancelled } else { Fail::IllCond }); }
        }
        crate::amg::trace("solved");
        // the forces that go with the answer: K U from the matrix in the free unknowns, from the elements in the held ones
        a.mul(&up, &mut fp); drop(a);
        let mut u = vec![0.0; nt]; let mut fi = vec![0.0; nt];
        for new in 0..nn { let old = order[new] as usize; for d in 0..3 { u[old * 3 + d] = up[new * 3 + d]; fi[old * 3 + d] = fp[new * 3 + d]; } }
        drop(up); drop(fp);
        self.internal_held(&u, fix, &mut fi);
        crate::amg::trace("forces");
        Ok(Some(Mg { u, fi, warp, its, bytes }))
    }

    /// The forces K U in the held unknowns only (the reactions before the loads are taken off): only the elements that touch one are worked out.
    pub fn internal_held(&self, u: &[f64], fix: &[u8], f: &mut [f64]) {
        let (nen, nd) = (self.nen(), self.nd()); let ned = nen * nd;
        let mut ue = vec![0.0; ned]; let mut idx = vec![0usize; ned]; let mut k = vec![0.0; ned * ned];
        for i in 0..u.len() { if fix[i] != 0 { f[i] = 0.0; } }
        for e in 0..self.ne() {
            let (mut any, mut heldhere) = (false, false);
            for a in 0..nen { for b in 0..nd { let q = self.conn[e * nen + a] as usize * nd + b; idx[a * nd + b] = q; ue[a * nd + b] = u[q]; if u[q] != 0.0 { any = true; } if fix[q] != 0 { heldhere = true; } } }
            if !any || !heldhere { continue; }
            self.elem_stiff(e, &mut k);
            for a in 0..ned { if fix[idx[a]] != 0 { let mut s = 0.0; for b in 0..ned { s += k[a * ned + b] * ue[b]; } f[idx[a]] += s; } }
        }
        self.ext_forces(u, f, Some(fix));
    }
    /// Forces in the nodes that go with nodal values U (K U), element by element.
    pub fn internal(&self, u: &[f64]) -> Vec<f64> { self.internal_with(u, None) }
    /// The same, with the element matrices kept from the assembly when there are any (the same numbers, not worked out twice).
    pub fn internal_with(&self, u: &[f64], kept: Option<&[f64]>) -> Vec<f64> {
        let (nen, nd) = (self.nen(), self.nd()); let ned = nen * nd;
        let kept = match kept { Some(v) if v.len() == self.ne() * ned * ned => Some(v), _ => None };
        let mut f = vec![0.0; u.len()]; let mut ue = vec![0.0; ned]; let mut idx = vec![0usize; ned];
        for e in 0..self.ne() {
            let mut any = false;
            for a in 0..nen { for b in 0..nd { let q = self.conn[e * nen + a] as usize * nd + b; idx[a * nd + b] = q; ue[a * nd + b] = u[q]; if u[q] != 0.0 { any = true; } } }
            if !any { continue; }
            let fresh; let k: &[f64] = match kept { Some(v) => &v[e * ned * ned..(e + 1) * ned * ned], None => { fresh = self.elem_k(e).k; &fresh } };
            for a in 0..ned { let mut s = 0.0; for b in 0..ned { s += k[a * ned + b] * ue[b]; } f[idx[a]] += s; }
        }
        self.ext_forces(u, &mut f, None);
        f
    }
    pub fn centres(&self, u: &[f64]) -> Vec<f64> {
        let (nen, nd) = (self.nen(), self.nd()); let mut out = vec![0.0; 6 * self.ne()]; let mut ue = vec![0.0; nen * nd]; let mut xe = [0.0; 24];
        for e in 0..self.ne() {
            self.elem_x(e, &mut xe);
            for a in 0..nen { for b in 0..nd { ue[a * nd + b] = u[self.conn[e * nen + a] as usize * nd + b]; } }
            let c = self.elem.centre(&xe[..3 * nen], &ue, self.mat(e));
            out[6 * e..6 * e + 6].copy_from_slice(&c);
        }
        out
    }

    /// Pick the solver: the profile solver for small models (the same numbers as the old app), a sparse factor in single
    /// precision under conjugate gradients for larger shells, multigrid under conjugate gradients for larger solids.
    /// `method` forces one: 1 profile, 2 sparse, 3 conjugate gradients with block Jacobi, 4 mixed, 5 multigrid (solids).
    pub fn solve(&self, fix: &[u8], f: &[f64], o: &Opts, progress: &mut dyn FnMut(i32, f64) -> bool) -> Result<SolveOut, (Fail, i64, f64)> {
        let (nn, nd) = (self.nn(), self.nd()); let nt = nn * nd;
        if nn == 0 || (self.ne() == 0 && self.ext.is_empty()) { return Err((Fail::Empty, -1, 0.0)); }
        let (mut held, mut loaded, mut any) = (0, false, false);
        for i in 0..nt { if f[i] != 0.0 { any = true; } if fix[i] != 0 { held += 1; } else if f[i] != 0.0 { loaded = true; } }
        // springs to the ground hold a model too: whether they hold it in every direction shows when it is factored
        if held == 0 && !self.ext.iter().any(|x| x.nodes.len() == 1 && x.k.iter().any(|&v| v != 0.0)) { return Err((Fail::NoSupport, -1, 0.0)); }
        if !loaded { return Err((if any { Fail::Held } else { Fail::NoLoad }, -1, 0.0)); }
        crate::amg::trace("solve");
        let g = self.graph();
        let gs = if self.kind == 2 { Some(self.block_graph()) } else { None }; let (bn, bd) = (self.bn(), self.bd());
        crate::amg::trace("graph");
        let num = Numbering::best(nn, nd, self.nen(), &self.conn_all(), fix, &g);
        crate::amg::trace("numbering");
        if o.cap > 0.0 && num.work > o.cap { return Err((Fail::TooBig, num.n as i64, num.work)); }
        let mut method = o.method; let mut auto5 = false; let mut g = g;
        if method == 5 && nd != 3 { method = 0; }   // multigrid is for solids; anything else gets the automatic choice
        // beams, rods, springs and links make the matrix far stiffer in places: such a model is always factored, never iterated
        if !self.ext.is_empty() && method != 1 && method != 2 { method = if num.work <= CAP { 1 } else { 2 }; }
        let mut symb = None;
        if method == 0 {
            method = if nd == 3 && num.size() > SOLID_PROFILE { auto5 = num.work <= CAP; 5 } else if num.work <= CAP { 1 } else if nd == 3 { 5 } else { 2 };
            if method == 2 {
                // a shell model whose sparse factor would not fit a phone comfortably goes to the iterative solver instead
                // big shell models: the sparse factor kept in single precision (half the memory) preconditions conjugate gradients,
                // which take it back to full precision in a few steps; if even that does not fit a phone comfortably, block Jacobi instead
                let gb = gs.as_ref().unwrap_or(&g);
                let sc = self.sparse_symbolic(gb); let ab = ((gb.list.len() + bn) * bd * bd * 8) as f64;
                let s32: SparseChol<f32> = sc.restore();
                method = if s32.bytes() + ab + (nt * 8 * 5) as f64 <= SOFT_MEM.min(o.mem) { symb = Some(s32); 4 } else { 3 };
            }
        }
        let mut u; let warp; let mut its = 0; let bytes; let mut fi5: Option<Vec<f64>> = None;
        let ksize = self.ne() * (self.nen() * nd) * (self.nen() * nd);
        let mut kept: Option<Vec<f64>> = if method != 5 && ksize * 8 <= KEEP_MEM { Some(Vec::with_capacity(ksize)) } else { None };
        let mut mg = None;
        // the factor of a model with parts is kept for a step of refinement: stiff links beside soft springs cost a direct solve digits
        let (mut sky, mut sp): (Option<Vec<f64>>, Option<SparseChol>) = (None, None);
        if method == 5 {
            progress(1, 0.0);
            // chosen automatically for a model the profile solver can also do, it hands over to that solver if it gets nowhere
            let gg = if auto5 { Graph { ptr: g.ptr.clone(), list: g.list.clone() } } else { std::mem::replace(&mut g, Graph { ptr: Vec::new(), list: Vec::new() }) };
            mg = match self.solve_mg(gg, fix, f, o, !auto5, progress) { Ok(m) => m, Err(e) => return Err(if e == Fail::TooBig { (e, num.n as i64, num.work) } else { (e, -1, 0.0) }) };
            if mg.is_none() { method = 1; }
        }
        if let Some(m) = mg {
            u = m.u; warp = m.warp; its = m.its; bytes = m.bytes; fi5 = Some(m.fi);
        } else if method == 1 {
            u = vec![0.0; nt];
            bytes = num.size() as f64 * 8.0;
            if bytes > o.mem { return Err((Fail::TooBig, num.n as i64, num.work)); }
            progress(1, 0.0);
            let (mut val, w, _) = self.assemble_skyline(&num, None, kept.as_mut()); warp = w;
            if !progress(2, 0.0) { return Err((Fail::Cancelled, -1, 0.0)); }
            if let Err(bad) = Skyline::factor(&mut val, &num) { return Err((Fail::Unstable, eq_node(&num.eq, bad, nd), 0.0)); }
            let mut x = vec![0.0; num.n];
            for i in 0..nt { if num.eq[i] >= 0 { x[num.eq[i] as usize] = f[i]; } }
            Skyline::backsolve(&val, &num, &mut x);
            for i in 0..nt { if num.eq[i] >= 0 { u[i] = x[num.eq[i] as usize]; } }
            if !self.ext.is_empty() { sky = Some(val); }
        } else {
            u = vec![0.0; nt];
            let mut ff = f.to_vec(); for i in 0..nt { if fix[i] != 0 { ff[i] = 0.0; } }
            let gb = gs.as_ref().unwrap_or(&g); let per = (bn / nn.max(1)).max(1) as i64;
            progress(1, 0.0);
            if method == 2 {
                let mut sc: SparseChol = self.sparse_symbolic(gb);
                let est = sc.bytes() + ((gb.list.len() + bn) * bd * bd * 8) as f64;
                if est > o.mem { return Err((Fail::TooBig, num.n as i64, num.work)); }
                let (a, w) = self.assemble_block(gb, fix, None, &mut None, kept.as_mut()); warp = w;
                bytes = sc.bytes() + a.bytes();
                if !progress(2, 0.0) { return Err((Fail::Cancelled, -1, 0.0)); }
                let mut cb = |j: usize| progress(2, j as f64 / bn as f64);
                match sc.factor(&a, &mut cb) { Ok(()) => {}, Err(-2) => return Err((Fail::Cancelled, -1, 0.0)), Err(node) => return Err((Fail::Unstable, node / per, 0.0)) }
                drop(a);
                u.copy_from_slice(&ff); sc.solve(&mut u);
                if !self.ext.is_empty() { sp = Some(sc); }
            } else if method == 4 {
                let mut sc: SparseChol<f32> = match symb.take() { Some(sc) => sc, None => self.sparse_symbolic(gb).restore() };
                let est = sc.bytes() + ((gb.list.len() + bn) * bd * bd * 8) as f64 + (nt * 8 * 5) as f64;
                if est > o.mem { return Err((Fail::TooBig, num.n as i64, num.work)); }
                let (a, w) = self.assemble_block(gb, fix, None, &mut None, kept.as_mut()); warp = w;
                bytes = est;
                if !progress(2, 0.0) { return Err((Fail::Cancelled, -1, 0.0)); }
                let mut cb = |j: usize| progress(2, j as f64 / bn as f64);
                match sc.factor(&a, &mut cb) { Ok(()) => {}, Err(-2) => return Err((Fail::Cancelled, -1, 0.0)), Err(node) => return Err((Fail::Unstable, node / per, 0.0)) }
                let mut cb = |it: usize, _rel: f64| progress(3, it as f64);
                let r = pcg(&a, &sc, &ff, &mut u, o.rtol, 200, &mut cb);
                its = r.iterations;
                if !r.ok { return Err((if r.cancelled { Fail::Cancelled } else { Fail::IllCond }, -1, r.rel)); }
            } else {
                let est = ((gb.list.len() + bn) * bd * bd * 8) as f64 + (nt * 8 * 6) as f64;
                if est > o.mem { return Err((Fail::TooBig, num.n as i64, num.work)); }
                let (a, w) = self.assemble_block(gb, fix, None, &mut None, kept.as_mut()); warp = w;
                let pre = match BlockJacobi::new(&a) { Some(p) => p, None => return Err((Fail::Unstable, -1, 0.0)) };
                bytes = a.bytes() + pre.bytes() + (nt * 8 * 5) as f64;
                let mut cb = |it: usize, rel: f64| progress(3, (it as f64) + rel.min(1.0) * 0.0);
                let r = pcg(&a, &pre, &ff, &mut u, o.rtol, 20 * nt + 1000, &mut cb);
                its = r.iterations;
                if !r.ok { return Err((if r.cancelled { Fail::Cancelled } else { Fail::IllCond }, -1, r.rel)); }
            }
        }
        for i in 0..nt { if !u[i].is_finite() { return Err((Fail::IllCond, -1, 0.0)); } }
        let mut fi = match fi5 { Some(v) => v, None => self.internal_with(&u, kept.as_deref()) };
        let ndu = self.nd();
        let measure = |fi: &[f64], u: &[f64], r: &mut [f64]| -> (f64, f64) {
            let (mut res, mut scale) = (0f64, 0f64);
            for i in 0..nt {
                if fix[i] != 0 { r[i] = fi[i] - f[i]; if r[i].abs() > scale { scale = r[i].abs(); } }
                else { let d = (fi[i] - f[i]).abs(); if d > res { res = d; } if f[i].abs() > scale { scale = f[i].abs(); } }
            }
            // a spring to the ground is a support too: what it carries sets the scale as the pull of a held unknown does
            for x in &self.ext {
                if x.nodes.len() != 1 || x.k.is_empty() { continue; }
                let q = x.nodes[0] as usize * ndu;
                for a in 0..ndu { let mut s = 0.0; for b in 0..ndu { s += x.k[a * ndu + b] * u[q + b]; } if s.abs() > scale { scale = s.abs(); } }
            }
            (res, if scale > 0.0 { res / scale } else { 0.0 })
        };
        let mut r = vec![0.0; nt];
        let (mut left, mut residual) = measure(&fi, &u, &mut r);
        // up to two steps of refinement with the factor at hand, kept only where they bring down what is left out of balance
        for _ in 0..2 {
            if residual <= 1e-8 || (sky.is_none() && sp.is_none()) { break; }
            let mut d = vec![0.0; nt]; for i in 0..nt { if fix[i] == 0 { d[i] = f[i] - fi[i]; } }
            let mut u2 = u.clone();
            if let Some(val) = &sky {
                let mut x = vec![0.0; num.n];
                for i in 0..nt { if num.eq[i] >= 0 { x[num.eq[i] as usize] = d[i]; } }
                Skyline::backsolve(val, &num, &mut x);
                for i in 0..nt { if num.eq[i] >= 0 { u2[i] += x[num.eq[i] as usize]; } }
            } else if let Some(sc) = sp.as_mut() {
                sc.solve(&mut d); for i in 0..nt { if fix[i] == 0 { u2[i] += d[i]; } }
            }
            if u2.iter().any(|v| !v.is_finite()) { break; }
            let fi2 = self.internal_with(&u2, kept.as_deref()); let mut r2 = vec![0.0; nt];
            let (left2, res2) = measure(&fi2, &u2, &mut r2);
            if left2 >= left { break; }
            u = u2; fi = fi2; r = r2; left = left2; residual = res2;
        }
        drop(kept); drop(sky); drop(sp); drop(fi);
        if residual > 1e-5 { return Err((Fail::IllCond, -1, residual)); }
        Ok(SolveOut { u, r, residual, n: num.n, work: num.work, size: num.size() as f64, warp, method, iterations: its, bytes })
    }

    /* ---------- vibration modes: subspace iteration on K + shift M ---------- */
    pub fn modes_begin(&mut self, fix: &[u8], want: usize, o: &Opts, tol: f64, max_it: usize) -> Result<(), (Fail, i64, f64)> {
        let (nn, nd, nen) = (self.nn(), self.nd(), self.nen()); let ned = nd * nen; let nt = nn * nd;
        if nn == 0 || (self.ne() == 0 && self.ext.is_empty()) { return Err((Fail::Empty, -1, 0.0)); }
        let g = self.graph();
        let num = Numbering::best(nn, nd, nen, &self.conn_all(), fix, &g); let n = num.n;
        if n == 0 { return Err((Fail::Empty, -1, 0.0)); }
        if o.cap > 0.0 && num.work > o.cap { return Err((Fail::TooBig, n as i64, num.work)); }
        // `massy` marks the free unknowns that carry mass: there are no more modes than those, and no more trial shapes may be used
        let (mut tk, mut tm) = (0.0, 0.0); let mut massy = vec![false; n];
        for e in 0..self.ne() {
            let el = self.elem_k(e);
            for a in 0..nen { for c in 0..nd {
                let q0 = num.eq[self.conn[e * nen + a] as usize * nd + c];
                if q0 >= 0 {
                    let mv = el.mm[a * (nen + 1)] * (if c < 3 { el.mt } else { el.mr * (1.0 - el.nz[c - 3] * el.nz[c - 3]) });
                    tk += el.k[(a * nd + c) * (ned + 1)]; tm += mv; if mv > 0.0 { massy[q0 as usize] = true; }
                }
            } }
        }
        // parts without mass (springs, stiff links) stay out of the sum that sets the shift: a link is thousands of times stiffer
        // than what it joins and would lift the shift far above the first modes. They count only when nothing else has stiffness.
        let mut tk_light = 0.0;
        for x in &self.ext {
            let nx = x.nodes.len() * nd;
            for a in 0..nx {
                let q0 = num.eq[x.nodes[a / nd] as usize * nd + a % nd]; if q0 < 0 { continue; }
                if x.m.is_empty() { tk_light += x.k[a * (nx + 1)]; } else { tk += x.k[a * (nx + 1)]; let mv = x.m[a * (nx + 1)]; tm += mv; if mv > 0.0 { massy[q0 as usize] = true; } }
            }
        }
        if !(tk > 0.0) { tk = tk_light; }
        let nm = massy.iter().filter(|&&v| v).count(); drop(massy);
        if !(tm > 0.0) || nm == 0 { return Err((Fail::IllCond, -1, 0.0)); }
        let sig = 1e-7 * tk / tm;
        let mut method = o.method; if method == 0 || method == 3 { method = if num.work <= CAP { 1 } else { 2 }; }
        let (fac, mass) = if method == 1 {
            if num.size() as f64 * 8.0 > o.mem { return Err((Fail::TooBig, n as i64, num.work)); }
            let (mut val, _, mass) = self.assemble_skyline(&num, Some(sig), None);
            if Skyline::factor(&mut val, &num).is_err() { return Err((Fail::IllCond, -1, 0.0)); }
            (Factored::Sky(Numbering { eq: num.eq.clone(), n: num.n, first: num.first.clone(), ptr: num.ptr.clone(), work: num.work }, val), mass)
        } else {
            let gs = if self.kind == 2 { Some(self.block_graph()) } else { None }; let gb = gs.as_ref().unwrap_or(&g); let (bn, bd) = (self.bn(), self.bd());
            let mut sc = self.sparse_symbolic(gb);
            if sc.bytes() + ((gb.list.len() + bn) * bd * bd * 8) as f64 > o.mem { return Err((Fail::TooBig, n as i64, num.work)); }
            let mut cache = Some(Vec::new());
            let (a, _) = self.assemble_block(gb, fix, Some(sig), &mut cache, None);
            if sc.factor(&a, &mut |_| true).is_err() { return Err((Fail::IllCond, -1, 0.0)); }
            (Factored::Sparse(sc), cache.unwrap())
        };
        // where every unknown sits in the trial shapes
        let (row, nr): (Vec<i32>, usize) = match &fac {
            Factored::Sky(..) => (num.eq.clone(), n),
            Factored::Sparse(sc) => {
                let mut row = vec![-1i32; nt];
                let bd = self.bd();   // the factor's own blocks: nodes, or the split nodes of a joined model
                for (k, &v) in sc.perm.iter().enumerate() { for d in 0..bd { if num.eq[v as usize * bd + d] >= 0 { row[v as usize * bd + d] = (k * bd + d) as i32; } } }
                (row, nt)
            }
        };
        let mut eqs = vec![0i32; self.ne() * ned]; let mut total = 0.0;
        for e in 0..self.ne() { for a in 0..nen {
            for c in 0..nd { eqs[e * ned + a * nd + c] = row[self.conn[e * nen + a] as usize * nd + c]; }
            for b in 0..nen { total += mass[e].mm[a * nen + b] * mass[e].mt; }
        } }
        for x in &self.ext { total += x.mass(nd); }
        let want = want.min(n).min(nm); let q = n.min(nm).min((2 * want).max(want + 8));
        // the same starting shapes as ever: shape 0 all ones, the others from the fixed random sequence, in equation order
        let mut of_eq = vec![0usize; n]; for i in 0..nt { if num.eq[i] >= 0 { of_eq[num.eq[i] as usize] = row[i] as usize; } }
        let mut y = vec![0.0; nr * q]; let mut lcg = Lcg::new(12345);
        for c in 0..q { for i in 0..n { y[of_eq[i] * q + c] = lcg.next(); } }
        for i in 0..n { y[of_eq[i] * q] = 1.0; }
        drop(of_eq);
        let mut st = ModesState { fac, row, nr, n, work: num.work, mass, eqs, total, sig, want, q, y, z: vec![0.0; nr * q], w: vec![0.0; nr * q],
            mu: Vec::new(), last: None, it: 0, conv: false, tol, max_it, nt, fix: fix.to_vec(), moved: 0, moved_at: 0 };
        let mut z = std::mem::take(&mut st.z); self.mul_m(&st, &st.y, &mut z); st.z = z;
        self.modes = Some(st);
        Ok(())
    }
    /// y = M x for all the trial shapes at once (rows of q).
    fn mul_m(&self, st: &ModesState, x: &[f64], y: &mut [f64]) {
        let (nd, nen, q) = (self.nd(), self.nen(), st.q); let ned = nd * nen;
        for v in y.iter_mut() { *v = 0.0; }
        let mut t = vec![0.0; 3 * q];
        for e in 0..self.ne() {
            let me = &st.mass[e]; let o = e * ned;
            for a in 0..nen { for b in 0..nen {
                let m = me.mm[a * nen + b]; if m == 0.0 { continue; }
                let (pa, pb) = (o + a * nd, o + b * nd); let mt = m * me.mt;
                for c in 0..3 {
                    let (ia, ib) = (st.eqs[pa + c], st.eqs[pb + c]);
                    if ia >= 0 && ib >= 0 { let (ya, xb) = (&mut y[ia as usize * q..ia as usize * q + q], &x[ib as usize * q..ib as usize * q + q]); for k in 0..q { ya[k] += mt * xb[k]; } }
                }
                if nd == 6 {
                    let nz = me.nz; let mr = m * me.mr;
                    for d in 0..3 { let ib = st.eqs[pb + 3 + d]; let td = &mut t[d * q..d * q + q]; if ib >= 0 { td.copy_from_slice(&x[ib as usize * q..ib as usize * q + q]); } else { for v in td.iter_mut() { *v = 0.0; } } }
                    for d in 0..3 {
                        let ia = st.eqs[pa + 3 + d]; if ia < 0 { continue; }
                        let ya = &mut y[ia as usize * q..ia as usize * q + q];
                        for k in 0..q { let dn = nz[0] * t[k] + nz[1] * t[q + k] + nz[2] * t[2 * q + k]; ya[k] += mr * (t[d * q + k] - nz[d] * dn); }
                    }
                }
            } }
        }
        // the parts that are not elements: their own mass tables, straight on the rows of their unknowns
        for p in &self.ext {
            if p.m.is_empty() { continue; }
            let nx = p.nodes.len() * nd;
            for a in 0..nx {
                let ia = st.row[p.nodes[a / nd] as usize * nd + a % nd]; if ia < 0 { continue; }
                for b in 0..nx {
                    let m = p.m[a * nx + b]; if m == 0.0 { continue; }
                    let ib = st.row[p.nodes[b / nd] as usize * nd + b % nd]; if ib < 0 { continue; }
                    let (ya, xb) = (&mut y[ia as usize * q..ia as usize * q + q], &x[ib as usize * q..ib as usize * q + q]);
                    for k in 0..q { ya[k] += m * xb[k]; }
                }
            }
        }
    }
    /// One round. Ok(true) when settled or out of rounds; Err on breakdown.
    /// On entry y holds the trial shapes X and z holds M X. The round solves (K + shift M) Y = M X for all shapes in one pass,
    /// takes the small problem in the space of Y, and leaves the turned shapes in y and M times them in z (from M Y, turned
    /// the same way, so the mass is applied once a round).
    pub fn modes_round(&mut self) -> Result<bool, Fail> {
        let mut st = self.modes.take().ok_or(Fail::Empty)?;
        let (nr, q) = (st.nr, st.q);
        let sprung = self.ext.iter().any(|x| x.nodes.len() == 1 && x.k.iter().any(|&v| v != 0.0));   // a body on springs to the ground
        let mut y = std::mem::take(&mut st.y); let mut w = std::mem::take(&mut st.w);
        y.copy_from_slice(&st.z);
        match &st.fac { Factored::Sky(num, val) => Skyline::backsolve_many(val, num, &mut y, q), Factored::Sparse(sc) => sc.solve_many(&mut y, q) }
        self.mul_m(&st, &y, &mut w);
        let mut kr = vec![0.0; q * q]; let mut mr = vec![0.0; q * q];
        for r in 0..nr {
            let (yr, zr, wr) = (&y[r * q..r * q + q], &st.z[r * q..r * q + q], &w[r * q..r * q + q]);
            for i in 0..q { let yi = yr[i]; if yi == 0.0 { continue; } let (ki, mi) = (&mut kr[i * q..i * q + q], &mut mr[i * q..i * q + q]); for j in i..q { ki[j] += yi * zr[j]; mi[j] += yi * wr[j]; } }
        }
        for i in 0..q { for j in i + 1..q { kr[j * q + i] = kr[i * q + j]; mr[j * q + i] = mr[i * q + j]; } }
        // The small problem in the space of Y, kr c = mu mr c, is taken by way of kr, the side that is always firmly positive:
        // kr = L L', then the modes of L^-1 mr L'^-1, whose values are 1 / mu. A heavy mass among light parts makes the shapes
        // nearly alike as the mass sees them (mr close to singular), while as the stiffness sees them they stay apart.
        if !chol(&mut kr, q) { st.y = y; st.w = w; self.modes = Some(st); return Err(Fail::IllCond); }
        let mut c = vec![0.0; q * q];
        for j in 0..q { for i in 0..q { let mut s = mr[i * q + j]; for k in 0..i { s -= kr[i * q + k] * c[k * q + j]; } c[i * q + j] = s / kr[i * q + i]; } }
        for i in 0..q { for j in 0..q { let mut s = c[i * q + j]; for k in 0..j { s -= kr[j * q + k] * c[i * q + k]; } c[i * q + j] = s / kr[j * q + j]; } }
        for i in 0..q { for j in i + 1..q { let v = (c[i * q + j] + c[j * q + i]) / 2.0; c[i * q + j] = v; c[j * q + i] = v; } }
        let (wv, v) = jacobi(&mut c, q, 1e-28, 60);
        let mut ord: Vec<usize> = (0..q).collect();
        ord.sort_by(|&p, &r| wv[r].partial_cmp(&wv[p]).unwrap_or(std::cmp::Ordering::Equal));   // the largest 1 / mu first: the lowest mode
        let top = wv[ord[0]];
        if !(top > 0.0) { st.y = y; st.w = w; self.modes = Some(st); return Err(Fail::IllCond); }
        // a shape with next to no mass in it has no mode of its own: it is kept as it is and sorted last
        let live = |t: f64| t > 1e-14 * top;
        let mut qm = vec![0.0; q * q];
        for j in 0..q {
            let src = ord[j];
            for i in (0..q).rev() { let mut s = v[i * q + src]; for k in i + 1..q { s -= kr[k * q + i] * qm[k * q + j]; } qm[i * q + j] = s / kr[i * q + i]; }
            if live(wv[src]) { let f = 1.0 / wv[src].sqrt(); for i in 0..q { qm[i * q + j] *= f; } }   // unit modal mass
        }
        // turn the shapes and M times them, row by row: y = Y Q in place, z = (M Y) Q
        let mut t = vec![0.0; q];
        for r in 0..nr {
            let yr = &mut y[r * q..r * q + q];
            for v in t.iter_mut() { *v = 0.0; }
            for k in 0..q { let yk = yr[k]; if yk == 0.0 { continue; } let qk = &qm[k * q..k * q + q]; for j in 0..q { t[j] += qk[j] * yk; } }
            yr.copy_from_slice(&t);
            let (wr, zr) = (&w[r * q..r * q + q], &mut st.z[r * q..r * q + q]);
            for v in zr.iter_mut() { *v = 0.0; }
            for k in 0..q { let wk = wr[k]; if wk == 0.0 { continue; } let qk = &qm[k * q..k * q + q]; for j in 0..q { zr[j] += qk[j] * wk; } }
        }
        st.y = y; st.w = w;
        st.mu = ord.iter().map(|&o| if live(wv[o]) { 1.0 / wv[o] } else { 1e300 }).collect(); st.it += 1;
        if let Some(last) = &st.last {
            let mut worst = 0f64;
            for j in 0..st.want { worst = worst.max((st.mu[j] - last[j]).abs() / st.mu[j].abs().max(st.sig)); }
            if worst < st.tol { st.conv = true; }
        }
        st.last = Some(st.mu.clone());
        // The first shift is set from the stiffest parts, so that a body nothing holds can still be factored. Where the model
        // has parts far stiffer than the way it sways as a whole, such as thin solid cells in a tall tower, that shift lies far
        // above the wanted modes: seen through it they all look alike and the rounds hardly move. Once two rounds have shown
        // that, the shift moves down to the wanted modes as they are known by then, and the rounds go on from the shapes found
        // so far. The first guess of the modes is rough, so the shift may move a second time, and no more.
        // On a body on springs to the ground it also moves when the lowest mode is tiny beside the shift without being a free
        // movement of the whole body: seen from so high a shift, such a mode is hard to tell from one.
        if !st.conv && st.moved < 2 && st.it >= st.moved_at + 2 && st.it < st.max_it {
            let top = st.mu[st.want - 1] - st.sig; let low = st.mu[0] - st.sig;
            let far = top < (if st.moved == 0 { 0.05 } else { 0.3 }) * st.sig; let faint = sprung && low > 1e-5 * st.sig && low < 1e-2 * st.sig;
            if top > 1e-5 * st.sig && (far || faint) {
                // a faint lowest mode, as of a body on soft springs, sets the new shift: a hundred times its own value at most
                let to = if faint { top.min(100.0 * low) } else { top };
                st.moved += 1; st.moved_at = st.it; let old = st.sig;
                if !self.refactor(&mut st, to) && !self.refactor(&mut st, old) { self.modes = Some(st); return Err(Fail::IllCond); }
                st.last = None;
            }
        }
        let done = st.conv || st.it >= st.max_it;
        self.modes = Some(st);
        Ok(done)
    }
    /// Factor K + sig M anew for the rounds, in the factor's own kind and order. False when it cannot be factored.
    fn refactor(&self, st: &mut ModesState, sig: f64) -> bool {
        let ok = match &mut st.fac {
            Factored::Sky(num, val) => { *val = Vec::new(); let (v, _, _) = self.assemble_skyline(num, Some(sig), None); *val = v; Skyline::factor(val, num).is_ok() }   // the old factor goes first, so the two are never held together
            Factored::Sparse(sc) => {
                let g = self.block_graph(); let mut none = None;
                let (a, _) = self.assemble_block(&g, &st.fix, Some(sig), &mut none, None);
                sc.factor(&a, &mut |_| true).is_ok()
            }
        };
        if ok { st.sig = sig; }
        ok
    }
}

pub fn eq_node(eq: &[i32], q: usize, nd: usize) -> i64 { for (i, &e) in eq.iter().enumerate() { if e == q as i32 { return (i / nd) as i64; } } -1 }

#[cfg(test)]
mod tests {
    use super::*;
    use crate::element::Mat;

    fn spring(k: f64, d: [f64; 3]) -> Vec<f64> {
        let mut m = vec![0.0; 36];
        for i in 0..3 { for j in 0..3 { let v = k * d[i] * d[j]; m[i * 6 + j] = v; m[(3 + i) * 6 + 3 + j] = v; m[i * 6 + 3 + j] = -v; m[(3 + i) * 6 + j] = -v; } }
        m
    }
    /// Two springs in a row, with nothing else in the model: the pull moves the middle by F / k1 and the end by F / k1 + F / k2,
    /// and the held end answers with -F. The same by the profile solver and by the sparse factor.
    #[test]
    fn springs_in_a_row() {
        let (k1, k2, f0) = (2000.0, 500.0, 30.0);
        for method in [1, 2] {
            let mut m = Model3s::new(1, vec![0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 2.0, 0.0, 0.0], Vec::new(), Vec::new(), vec![Mat { e: 1.0, nu: 0.0, t: 0.0, rho: 0.0 }], 0.0);
            m.ext.push(Ext { nodes: vec![0, 1], k: spring(k1, [1.0, 0.0, 0.0]), m: Vec::new() });
            m.ext.push(Ext { nodes: vec![1, 2], k: spring(k2, [1.0, 0.0, 0.0]), m: Vec::new() });
            let fix: Vec<u8> = vec![1, 1, 1, 0, 1, 1, 0, 1, 1]; let mut f = vec![0.0; 9]; f[6] = f0;
            let o = Opts { cap: 0.0, method, mem: 1e9, rtol: 1e-10 };
            let r = m.solve(&fix, &f, &o, &mut |_, _| true).ok().expect("solves");
            assert_eq!(r.method, method);
            assert!((r.u[3] - f0 / k1).abs() < 1e-12 && (r.u[6] - f0 / k1 - f0 / k2).abs() < 1e-12, "{:?}", r.u);
            assert!((r.r[0] + f0).abs() < 1e-9, "{:?}", r.r);
        }
    }
    /// Springs to the ground hold a model with nothing else held: two nodes joined by a spring, each on its own spring to the ground.
    #[test]
    fn held_by_ground_springs() {
        let (kg, kj, f0) = (1000.0, 4000.0, 60.0);
        for method in [1, 2] {
            let mut m = Model3s::new(1, vec![0.0, 0.0, 0.0, 1.0, 0.0, 0.0], Vec::new(), Vec::new(), vec![Mat { e: 1.0, nu: 0.0, t: 0.0, rho: 0.0 }], 0.0);
            m.ext.push(Ext { nodes: vec![0, 1], k: spring(kj, [1.0, 0.0, 0.0]), m: Vec::new() });
            let ground = vec![kg, 0.0, 0.0, 0.0, kg, 0.0, 0.0, 0.0, kg];
            m.ext.push(Ext { nodes: vec![0], k: ground.clone(), m: Vec::new() }); m.ext.push(Ext { nodes: vec![1], k: ground, m: Vec::new() });
            let fix = vec![0u8; 6]; let f = vec![0.0, 0.0, 0.0, f0, 0.0, 0.0];
            let r = m.solve(&fix, &f, &Opts { cap: 0.0, method, mem: 1e9, rtol: 1e-10 }, &mut |_, _| true).ok().expect("solves");
            // the load splits between the near ground spring and the way through the joining spring and the far one
            let far = 1.0 / (1.0 / kj + 1.0 / kg); let u1 = f0 / (kg + far); let u0 = u1 * far / kg;
            assert!((r.u[3] - u1).abs() < 1e-12 && (r.u[0] - u0).abs() < 1e-12, "{:?}", r.u);
        }
        let m = Model3s::new(1, vec![0.0, 0.0, 0.0, 1.0, 0.0, 0.0], Vec::new(), Vec::new(), vec![Mat { e: 1.0, nu: 0.0, t: 0.0, rho: 0.0 }], 0.0);
        assert!(matches!(m.solve(&[0u8; 6], &[1.0, 0.0, 0.0, 0.0, 0.0, 0.0], &Opts { cap: 0.0, method: 0, mem: 1e9, rtol: 1e-10 }, &mut |_, _| true), Err((Fail::Empty, _, _))));
    }
    /// A mass on a spring to the ground swings at the square root of k over m, each direction with its own spring; by both factors.
    #[test]
    fn a_mass_on_springs_swings() {
        let (k, mass) = ([400.0, 900.0, 2500.0], 4.0);
        for method in [1, 2] {
            let mut m = Model3s::new(1, vec![0.0, 0.0, 0.0], Vec::new(), Vec::new(), vec![Mat { e: 1.0, nu: 0.0, t: 0.0, rho: 0.0 }], 0.0);
            m.ext.push(Ext { nodes: vec![0], k: vec![k[0], 0.0, 0.0, 0.0, k[1], 0.0, 0.0, 0.0, k[2]], m: vec![mass, 0.0, 0.0, 0.0, mass, 0.0, 0.0, 0.0, mass] });
            m.modes_begin(&[0u8; 3], 3, &Opts { cap: 0.0, method, mem: 1e9, rtol: 0.0 }, 1e-10, 40).ok().expect("begins");
            while !m.modes_round().ok().expect("round") {}
            let st = m.modes.as_ref().unwrap();
            assert!((st.total - mass).abs() < 1e-12);
            for j in 0..3 { let lam = st.mu[j] - st.sig; assert!((lam - k[j] / mass).abs() < 1e-6 * k[j] / mass, "{} {}", lam, k[j] / mass); }
        }
    }
    /// A model with such parts is always factored, whatever solver is asked for.
    #[test]
    fn parts_force_a_factor() {
        let mut m = Model3s::new(1, vec![0.0, 0.0, 0.0, 1.0, 0.0, 0.0], Vec::new(), Vec::new(), vec![Mat { e: 1.0, nu: 0.0, t: 0.0, rho: 0.0 }], 0.0);
        m.ext.push(Ext { nodes: vec![0, 1], k: spring(100.0, [1.0, 0.0, 0.0]), m: Vec::new() });
        let fix: Vec<u8> = vec![1, 1, 1, 0, 1, 1]; let f = vec![0.0, 0.0, 0.0, 5.0, 0.0, 0.0];
        for method in [0, 3, 4, 5] {
            let r = m.solve(&fix, &f, &Opts { cap: 0.0, method, mem: 1e9, rtol: 1e-10 }, &mut |_, _| true).ok().expect("solves");
            assert_eq!(r.method, 1); assert!((r.u[3] - 0.05).abs() < 1e-14);
        }
    }
}
